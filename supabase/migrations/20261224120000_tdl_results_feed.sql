-- TDL results by HL7 (Mark Barretto, TDL, 9 December 2026): TDL puts one HL7 results message per
-- order in an Azure container, Clinic Hub collects it, files it and deletes it. A message whose
-- order number belongs to one of our orders, and whose surname and date of birth agree with that
-- patient, becomes a report waiting for a doctor's review straight away, unless it is a test
-- message or not final (then it waits, with the reason). Anything else waits for a PA to match it. Patients see nothing until a doctor releases the report, as before.
--
-- TDL's own test codes (HBGL, GHBI, TSH...) are mapped to the clinic's markers in marker_lab_codes.
-- A result whose code is not mapped yet is still kept, in the message, and shown to the doctor.

-- 1. The messages ------------------------------------------------------------------------------

create table public.lab_feed_messages (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('tdl')),
  message_id text not null check (char_length(message_id) between 1 and 100),
  order_number text not null check (char_length(order_number) between 1 and 40),
  lab_number text check (char_length(lab_number) <= 40),
  lab_order_id uuid references public.lab_orders (id) on delete restrict,
  patient_id uuid references public.patient_profiles (id) on delete restrict,
  lab_report_id uuid references public.lab_reports (id) on delete restrict,
  sample_date date,
  -- As the lab sent them, to match by hand. Cleared when a message is turned away.
  lab_surname text check (char_length(lab_surname) <= 100),
  lab_forename text check (char_length(lab_forename) <= 100),
  lab_dob date,
  tests jsonb not null check (jsonb_typeof(tests) = 'array' and pg_column_size(tests) < 500000),
  status text not null default 'needs_match' check (status in ('needs_match', 'imported', 'rejected')),
  handled_by uuid references public.staff_profiles (id) on delete restrict,
  reject_reason text check (char_length(reject_reason) <= 500),
  -- Why a message whose order matched still waits for a person: a test message, or results not final.
  hold_reason text check (char_length(hold_reason) <= 200),
  received_at timestamptz not null default now(),
  constraint lab_feed_messages_unique unique (provider, message_id),
  constraint lab_feed_messages_imported_has_report check ((status = 'imported') = (lab_report_id is not null and patient_id is not null))
);
comment on table public.lab_feed_messages is 'One HL7 results message from a lab feed (TDL). Imported into a lab report when matched; otherwise waits for a PA or doctor. Written by server code only.';
comment on column public.lab_feed_messages.tests is 'The message read into tests and results (lib/labs/hl7.ts), every line kept, mapped or not.';
create index lab_feed_messages_status_idx on public.lab_feed_messages (status, received_at desc);
create index lab_feed_messages_patient_id_idx on public.lab_feed_messages (patient_id);
create index lab_feed_messages_lab_order_id_idx on public.lab_feed_messages (lab_order_id);
create index lab_feed_messages_lab_report_id_idx on public.lab_feed_messages (lab_report_id);
create index lab_feed_messages_handled_by_idx on public.lab_feed_messages (handled_by);

alter table public.lab_feed_messages enable row level security;
alter table public.lab_feed_messages force row level security;
revoke all on public.lab_feed_messages from anon, authenticated;
grant select on public.lab_feed_messages to authenticated;

-- Unmatched lab results are for PAs only (clinic decision, 12 November 2026, as for unmatched lab
-- files; matching one here files a clinical report, so admins do not).
create policy "PAs read unmatched lab feed messages and the care team reads matched ones" on public.lab_feed_messages
  for select to authenticated
  using (
    (patient_id is null and (select private.has_role('pa')))
    or (patient_id is not null and ((select private.has_role('pa')) or (select private.has_role('doctor')) or (select private.has_role('nurse'))) and private.in_scope(patient_id))
  );

create trigger lab_feed_messages_write_audit_log after insert or update or delete on public.lab_feed_messages
  for each row execute function private.write_audit_log();

alter table public.lab_reports add column feed_message_id uuid references public.lab_feed_messages (id) on delete restrict;
create unique index lab_reports_feed_message_id_idx on public.lab_reports (feed_message_id);
comment on column public.lab_reports.feed_message_id is 'The lab feed message this report came from, with every line the lab sent.';
grant select (feed_message_id) on public.lab_reports to authenticated;

-- 2. The lab's codes for our markers -------------------------------------------------------------

create table public.marker_lab_codes (
  provider text not null check (provider in ('tdl')),
  code text not null check (code ~ '^[A-Za-z0-9/_.-]{1,20}$'),
  marker_id uuid not null references public.markers (id) on delete restrict,
  created_by uuid references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (provider, code)
);
comment on table public.marker_lab_codes is 'Which clinic marker a lab''s own test code is (TDL HBGL is haemoglobin). Used when results arrive by a lab feed.';
create index marker_lab_codes_marker_id_idx on public.marker_lab_codes (marker_id);
create index marker_lab_codes_created_by_idx on public.marker_lab_codes (created_by);

alter table public.marker_lab_codes enable row level security;
alter table public.marker_lab_codes force row level security;
revoke all on public.marker_lab_codes from anon, authenticated;
grant select on public.marker_lab_codes to authenticated;
grant insert (provider, code, marker_id, created_by) on public.marker_lab_codes to authenticated;

create policy "Doctors, PAs and nurses read the lab code list" on public.marker_lab_codes
  for select to authenticated
  using ((select private.has_role('pa')) or (select private.has_role('doctor')) or (select private.has_role('nurse')));
create policy "Doctors and PAs add a lab code, as themselves" on public.marker_lab_codes
  for insert to authenticated
  with check (((select private.has_role('pa')) or (select private.has_role('doctor'))) and created_by = (select private.my_staff_id()));

create trigger marker_lab_codes_write_audit_log after insert or update or delete on public.marker_lab_codes
  for each row execute function private.write_audit_log();

-- 3. Turning a message into a report --------------------------------------------------------------

-- Every mapped result becomes a value: a number in the marker's unit (converted when the lab's unit
-- has a known conversion), or text such as ">90" or "Negative". The lab's own range is kept when it
-- sent one and the unit is the marker's. One marker once per report: the first line wins.
create function private.import_lab_feed(_message uuid, _patient uuid, _staff uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg public.lab_feed_messages;
  ord public.lab_orders;
  partner uuid;
  report_id uuid;
  test jsonb;
  obs jsonb;
  m public.markers;
  conv public.marker_conversions;
  v numeric;
  u text;
  low numeric;
  high numeric;
  converted numeric;
  same_unit boolean;
  seen uuid[] := array[]::uuid[];
begin
  select * into msg from public.lab_feed_messages where id = _message for update;
  if not found or msg.status <> 'needs_match' then
    raise exception 'This lab message has already been dealt with.' using errcode = '23505';
  end if;
  if msg.lab_order_id is not null then
    select * into ord from public.lab_orders where id = msg.lab_order_id;
    if ord.patient_id <> _patient then
      raise exception 'That order belongs to another patient.' using errcode = '22023';
    end if;
  end if;
  partner := coalesce(ord.lab_partner_id, (select id from public.lab_partners where name ~* 'tdl|doctors laboratory' order by created_at limit 1));

  insert into public.lab_reports (patient_id, lab_order_id, lab_partner_id, external_lab_name, sample_date, status, feed_message_id)
  values (_patient, msg.lab_order_id, partner, case when partner is null then 'TDL' end,
          least(coalesce(msg.sample_date, current_date), current_date), 'awaiting_review', msg.id)
  returning id into report_id;

  for test in select * from jsonb_array_elements(msg.tests) loop
    for obs in select * from jsonb_array_elements(coalesce(test -> 'observations', '[]'::jsonb)) loop
      select mk.* into m
      from public.marker_lab_codes c join public.markers mk on mk.id = c.marker_id
      where c.provider = msg.provider and c.code = obs ->> 'code';
      if not found or m.id = any (seen) then continue; end if;

      u := nullif(btrim(obs ->> 'unit'), '');
      same_unit := u is null or u = m.unit;
      if jsonb_typeof(obs -> 'numeric') = 'number' then
        v := (obs ->> 'numeric')::numeric;
        if abs(v) > 1000000000 then continue; end if; -- not a real value: the line stays in the message
        if same_unit then
          converted := v;
        else
          select * into conv from public.marker_conversions c where c.marker_id = m.id and c.from_unit = u;
          if not found then continue; end if; -- no conversion: the line stays in the message for the doctor
          converted := round(v * conv.factor + conv.offset_value, 4);
        end if;
        low := case when same_unit and jsonb_typeof(obs -> 'low') = 'number' then (obs ->> 'low')::numeric else m.ref_low end;
        high := case when same_unit and jsonb_typeof(obs -> 'high') = 'number' then (obs ->> 'high')::numeric else m.ref_high end;
        insert into public.results (lab_report_id, patient_id, marker_id, value_numeric, unit, ref_low, ref_high, flag, original_value, original_unit)
        values (report_id, _patient, m.id, converted, m.unit, low, high, private.result_flag(converted, low, high),
                case when not same_unit then v end, case when not same_unit then u end);
      else
        if nullif(btrim(obs ->> 'value'), '') is null then continue; end if;
        insert into public.results (lab_report_id, patient_id, marker_id, value_text, unit, ref_low, ref_high)
        values (report_id, _patient, m.id, left(btrim(obs ->> 'value'), 200), coalesce(u, m.unit), m.ref_low, m.ref_high);
      end if;
      seen := seen || m.id;
    end loop;
  end loop;

  update public.lab_feed_messages
  set status = 'imported', patient_id = _patient, lab_report_id = report_id, handled_by = _staff
  where id = msg.id;

  if msg.lab_order_id is not null then
    update public.lab_orders set status = 'results_in'
    where id = msg.lab_order_id and status in ('sent_to_patient', 'paid', 'sample_taken');
  end if;
  return report_id;
end;
$$;
comment on function private.import_lab_feed(uuid, uuid, uuid) is 'Files a lab feed message as a report awaiting a doctor''s review. Called by receive_lab_feed and match_lab_feed only.';
revoke all on function private.import_lab_feed(uuid, uuid, uuid) from public, anon, authenticated;

-- A message from the feed. Our order number (the barcode without its dash, or the order reference)
-- finds the order; the surname and date of birth the lab sent must agree with that patient, or a
-- person matches it. Run as the service role only. A repeat of the same message does nothing.
create function private.receive_lab_feed(
  _provider text, _message_id text, _order_number text, _lab_number text,
  _surname text, _forename text, _dob date, _sample_date date, _tests jsonb, _hold text
)
returns table (message_id uuid, status text, is_new boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.lab_feed_messages;
  ord public.lab_orders;
  p public.patient_profiles;
  new_id uuid;
  key text := upper(regexp_replace(coalesce(_order_number, ''), '[^A-Za-z0-9]', '', 'g'));
  agrees boolean := false;
  surname_key text := lower(regexp_replace(coalesce(_surname, ''), '[^A-Za-z]', '', 'g'));
begin
  -- Service-role writes must name who made them (audit log, S-07).
  perform set_config('app.system_actor', 'tdl-feed', true);
  select * into existing from public.lab_feed_messages m where m.provider = _provider and m.message_id = _message_id;
  if found then
    perform set_config('app.system_actor', '', true);
    return query select existing.id, existing.status, false;
    return;
  end if;

  if key <> '' then
    -- A cancelled (or refunded) order, or an archived patient, never takes results by itself.
    select o.* into ord from public.lab_orders o
    where (upper(regexp_replace(coalesce(o.barcode, ''), '[^A-Za-z0-9]', '', 'g')) = key
       or upper(regexp_replace(o.order_ref, '[^A-Za-z0-9]', '', 'g')) = key)
      and o.status <> 'cancelled'
    limit 1;
    if found then
      select * into p from public.patient_profiles where id = ord.patient_id and archived_at is null;
      agrees := found and _dob is not null and p.date_of_birth = _dob and surname_key <> ''
        and lower(regexp_replace(p.last_name, '[^A-Za-z]', '', 'g')) = surname_key;
    end if;
  end if;

  insert into public.lab_feed_messages (provider, message_id, order_number, lab_number, lab_order_id, sample_date, lab_surname, lab_forename, lab_dob, tests, hold_reason)
  values (_provider, left(_message_id, 100), left(_order_number, 40), left(_lab_number, 40), case when agrees then ord.id end,
          case when _sample_date <= current_date then _sample_date end, left(_surname, 100), left(_forename, 100), _dob, _tests,
          left(nullif(btrim(_hold), ''), 200))
  returning id into new_id;

  -- Filed by itself only when the order, surname and date of birth agree and nothing holds it.
  if agrees and nullif(btrim(_hold), '') is null then
    perform private.import_lab_feed(new_id, ord.patient_id, null);
    perform set_config('app.system_actor', '', true);
    return query select new_id, 'imported'::text, true;
  else
    perform set_config('app.system_actor', '', true);
    return query select new_id, 'needs_match'::text, true;
  end if;
end;
$$;
revoke all on function private.receive_lab_feed(text, text, text, text, text, text, date, date, jsonb, text) from public, anon, authenticated;

create function public.receive_lab_feed(
  _provider text, _message_id text, _order_number text, _lab_number text,
  _surname text, _forename text, _dob date, _sample_date date, _tests jsonb, _hold text
)
returns table (message_id uuid, status text, is_new boolean)
language sql
security invoker
set search_path = ''
as $$ select * from private.receive_lab_feed(_provider, _message_id, _order_number, _lab_number, _surname, _forename, _dob, _sample_date, _tests, _hold); $$;
revoke all on function public.receive_lab_feed(text, text, text, text, text, text, date, date, jsonb, text) from public, anon, authenticated;
grant execute on function public.receive_lab_feed(text, text, text, text, text, text, date, date, jsonb, text) to service_role;
grant execute on function private.receive_lab_feed(text, text, text, text, text, text, date, date, jsonb, text) to service_role;

-- A PA matches a waiting message to a patient (unmatched results are for PAs only).
create function private.match_lab_feed(_message uuid, _patient uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff uuid := private.my_staff_id();
begin
  if staff is null or not private.has_role('pa') or not private.in_scope(_patient) then
    raise exception 'Only a PA can file lab results that were not matched.' using errcode = '42501';
  end if;
  return private.import_lab_feed(_message, _patient, staff);
end;
$$;
revoke all on function private.match_lab_feed(uuid, uuid) from public, anon;
grant execute on function private.match_lab_feed(uuid, uuid) to authenticated;

create function public.match_lab_feed(_message uuid, _patient uuid)
returns uuid
language sql
security invoker
set search_path = ''
as $$ select private.match_lab_feed(_message, _patient); $$;
revoke all on function public.match_lab_feed(uuid, uuid) from public, anon;
grant execute on function public.match_lab_feed(uuid, uuid) to authenticated;

-- A PA turns a waiting message away (not ours, a test message). The lab's personal
-- details are cleared; the row is kept for the record.
create function private.reject_lab_feed(_message uuid, _reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff uuid := private.my_staff_id();
begin
  if staff is null or not private.has_role('pa') then
    raise exception 'Only a PA can turn lab results away.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 1 and 500 then
    raise exception 'Say why, in 500 characters or fewer.' using errcode = '22023';
  end if;
  update public.lab_feed_messages
  set status = 'rejected', handled_by = staff, reject_reason = btrim(_reason),
      lab_surname = null, lab_forename = null, lab_dob = null, tests = '[]'::jsonb
  where id = _message and status = 'needs_match';
  if not found then
    raise exception 'This lab message has already been dealt with.' using errcode = '23505';
  end if;
end;
$$;
revoke all on function private.reject_lab_feed(uuid, text) from public, anon;
grant execute on function private.reject_lab_feed(uuid, text) to authenticated;

create function public.reject_lab_feed(_message uuid, _reason text)
returns void
language sql
security invoker
set search_path = ''
as $$ select private.reject_lab_feed(_message, _reason); $$;
revoke all on function public.reject_lab_feed(uuid, text) from public, anon;
grant execute on function public.reject_lab_feed(uuid, text) to authenticated;

-- 4. A starting list of TDL codes ------------------------------------------------------------------
-- TDL codes from their sample results, mapped to the clinic's markers where one with that code
-- exists (the base set in supabase/demo/demo-markers.sql). Others are mapped by a PA or doctor from
-- the results screen the first time they arrive. TDL's codes for some tests may differ from these
-- guesses: a clinician checks the list against TDL's test library before go-live.
insert into public.marker_lab_codes (provider, code, marker_id)
select 'tdl', c.tdl, m.id
from (values
  ('GHBI', 'HBA1C'), ('ALT', 'ALT'), ('EPI', 'EGFR'), ('TSH', 'TSH'), ('FT4', 'FT4'), ('FT3', 'FT3'),
  ('FERR', 'FERRITIN'), ('VITD', 'VITD'), ('B12', 'B12'), ('CRPH', 'CRP'), ('GLU', 'GLUCOSE'),
  ('CHO', 'TCHOL'), ('HDL', 'HDL'), ('LDL', 'LDL'), ('TRI', 'TRIG'), ('HBGL', 'HB'), ('HCT', 'HCT'),
  ('TESTO', 'TESTO'), ('SHBG', 'SHBG'), ('OEST', 'OEST'), ('PROG', 'PROG'),
  ('FSH', 'FSH'), ('LH', 'LH'), ('PSA', 'PSA')
) as c (tdl, ours)
join public.markers m on m.code = c.ours
on conflict do nothing;
