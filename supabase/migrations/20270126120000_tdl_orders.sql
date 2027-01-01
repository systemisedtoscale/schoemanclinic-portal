-- Blood test orders sent to TDL electronically, and the request form that goes with the sample (Mark Barretto, TDL,
-- 31 December 2026). Clinic Hub writes one HL7 order into TDL's requests container once the patient has paid; the lab
-- finds it by our order number, which is on the form. Nothing is sent until TDL's details are added and sending is on.

-- 1. Which panels ------------------------------------------------------------------------------------------------

alter table public.lab_panels add column send_to_tdl boolean not null default false;
comment on column public.lab_panels.send_to_tdl is 'The code is TDL''s own (GS1 to GS13, or one in their test library), so orders for it can be sent electronically.';

-- 2. What was sent -----------------------------------------------------------------------------------------------

create table public.tdl_order_messages (
  lab_order_id uuid primary key references public.lab_orders (id) on delete restrict,
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  reason text check (reason in ('name', 'details', 'notes', 'upload')),
  attempts integer not null default 1,
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint tdl_order_messages_reason_when_failed check ((status = 'failed') = (reason is not null)),
  constraint tdl_order_messages_time_when_sent check ((status = 'sent') = (sent_at is not null))
);
comment on table public.tdl_order_messages is 'One row for each blood test order sent to TDL electronically. Written by server code only; the message itself is not kept.';
create index tdl_order_messages_patient_id_idx on public.tdl_order_messages (patient_id);
create index tdl_order_messages_unsent_idx on public.tdl_order_messages (claimed_at) where status <> 'sent';
create trigger tdl_order_messages_write_audit_log after insert or update or delete on public.tdl_order_messages
  for each row execute function private.write_audit_log();

alter table public.tdl_order_messages enable row level security;
alter table public.tdl_order_messages force row level security;
revoke all on table public.tdl_order_messages from public, anon, authenticated, service_role;
grant select on public.tdl_order_messages to authenticated;
-- The server tells the team when an order already with TDL is refunded.
grant select (lab_order_id, status) on public.tdl_order_messages to service_role;
create policy "Doctors, PAs and admins in scope see what was sent to TDL" on public.tdl_order_messages
  for select to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  );

-- 3. The request -------------------------------------------------------------------------------------------------

-- What an order says, for the message and the form alike, so the two cannot differ. Called only by the functions below.
create function private.tdl_request(_order uuid)
returns table (
  barcode text, clinic_ref text, surname text, forename text, date_of_birth date, sex text, panel_code text,
  panel_name text, tubes text, fasting boolean, sample_date date, clinical_notes text, ordered_by text, ordered_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.barcode, p.clinic_ref, p.last_name, p.first_name, p.date_of_birth, p.sex, l.code,
    l.name, l.tubes, o.fasting, o.sample_date, o.clinical_notes, u.full_name, o.created_at
  from public.lab_orders o
  join public.patient_profiles p on p.id = o.patient_id
  join public.lab_panels l on l.id = o.panel_id and l.send_to_tdl
  join public.lab_partners b on b.id = o.lab_partner_id
  join public.staff_profiles s on s.id = o.ordered_by
  join public.profiles u on u.id = s.user_id
  where o.id = _order
    and o.barcode is not null
    and o.refunded_at is null
    -- Home kits wait until TDL has said how it takes them: the message and the form do not say one is needed.
    and o.route is distinct from 'tdl_kit'
    and o.status in ('paid', 'sample_taken')
    and b.name ~* 'tdl|doctors laboratory';
$$;
comment on function private.tdl_request(uuid) is 'Internal: a paid order as TDL needs it. Checks no permission, so it is granted to nobody.';

create function private.tdl_request_form(_order uuid)
returns table (
  barcode text, clinic_ref text, surname text, forename text, date_of_birth date, sex text, panel_code text,
  panel_name text, tubes text, fasting boolean, sample_date date, clinical_notes text, ordered_by text, ordered_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.barcode, r.clinic_ref, r.surname, r.forename, r.date_of_birth, r.sex, r.panel_code, r.panel_name, r.tubes, r.fasting, r.sample_date,
    -- Notes are for the team (18 November 2026): never on the patient's or guardian's copy, whoever else they are.
    case when o.patient_id in (select private.my_patient_ids()) then null else r.clinical_notes end,
    r.ordered_by, r.ordered_at
  from public.lab_orders o cross join lateral private.tdl_request(o.id) r
  where o.id = _order
    and (
      o.patient_id in (select private.my_patient_ids())
      or (((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) and private.in_scope(o.patient_id))
    );
$$;
comment on function private.tdl_request_form(uuid) is 'The request form for a paid TDL order, for the patient, their guardian, or a doctor, PA or admin.';

-- Takes one order to send. Nothing comes back when it is not for TDL, is already sent, or is being sent now.
create function private.claim_tdl_order(_order uuid)
returns table (
  barcode text, clinic_ref text, surname text, forename text, date_of_birth date, sex text, panel_code text,
  panel_name text, tubes text, fasting boolean, sample_date date, clinical_notes text, ordered_by text, ordered_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  patient uuid;
  taken integer;
begin
  perform set_config('app.system_actor', 'tdl-orders', true);
  select o.patient_id into patient
  from public.lab_orders o
  join public.lab_panels l on l.id = o.panel_id and l.send_to_tdl
  join public.patient_profiles p on p.id = o.patient_id and p.archived_at is null
  where o.id = _order and o.status in ('paid', 'sample_taken')
  for update of o;
  if not found or not exists (select 1 from private.tdl_request(_order)) then
    return;
  end if;
  insert into public.tdl_order_messages as m (lab_order_id, patient_id) values (_order, patient)
  on conflict (lab_order_id) do update
    set status = 'sending', reason = null, claimed_at = now(), attempts = m.attempts + 1
    -- A send cut short has no outcome: after ten minutes it can be tried again.
    where m.status = 'failed' or (m.status = 'sending' and m.claimed_at < now() - interval '10 minutes');
  get diagnostics taken = row_count;
  if taken = 1 then
    return query select * from private.tdl_request(_order);
  end if;
end;
$$;
comment on function private.claim_tdl_order(uuid) is 'Service role: takes one paid order to send to TDL, and returns what the message needs.';

create function private.finish_tdl_order(_order uuid, _reason text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select set_config('app.system_actor', 'tdl-orders', true);
  update public.tdl_order_messages
  set status = case when _reason is null then 'sent' else 'failed' end,
      reason = _reason,
      sent_at = case when _reason is null then now() end
  where lab_order_id = _order and status = 'sending';
$$;
comment on function private.finish_tdl_order(uuid, text) is 'Service role: records that an order reached TDL, or why it did not.';

-- For the daily job: orders paid in the last three days that were never sent, and failed ones up to five tries.
create function private.tdl_orders_to_send()
returns table (lab_order_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id
  from public.lab_orders o
  join public.lab_panels l on l.id = o.panel_id and l.send_to_tdl
  join public.lab_partners b on b.id = o.lab_partner_id and b.name ~* 'tdl|doctors laboratory'
  left join public.tdl_order_messages m on m.lab_order_id = o.id
  where o.status in ('paid', 'sample_taken') and o.refunded_at is null and o.route is distinct from 'tdl_kit'
    and (
      (m.lab_order_id is null and o.paid_at > now() - interval '3 days')
      or (m.attempts < 5 and (m.status = 'failed' or (m.status = 'sending' and m.claimed_at < now() - interval '10 minutes')))
    )
  order by o.paid_at
  limit 50;
$$;
comment on function private.tdl_orders_to_send() is 'Service role: paid orders still to reach TDL. An older one never sent is left for a person, who knows whether the sample was taken.';

create function public.tdl_request_form(_order uuid)
returns table (
  barcode text, clinic_ref text, surname text, forename text, date_of_birth date, sex text, panel_code text,
  panel_name text, tubes text, fasting boolean, sample_date date, clinical_notes text, ordered_by text, ordered_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from private.tdl_request_form(_order); $$;
create function public.claim_tdl_order(_order uuid)
returns table (
  barcode text, clinic_ref text, surname text, forename text, date_of_birth date, sex text, panel_code text,
  panel_name text, tubes text, fasting boolean, sample_date date, clinical_notes text, ordered_by text, ordered_at timestamptz
)
language sql volatile security invoker set search_path = ''
as $$ select * from private.claim_tdl_order(_order); $$;
create function public.finish_tdl_order(_order uuid, _reason text)
returns void language sql volatile security invoker set search_path = ''
as $$ select private.finish_tdl_order(_order, _reason); $$;
create function public.tdl_orders_to_send()
returns table (lab_order_id uuid) language sql stable security invoker set search_path = ''
as $$ select * from private.tdl_orders_to_send(); $$;

revoke all on function
  private.tdl_request(uuid), private.tdl_request_form(uuid), private.claim_tdl_order(uuid), private.finish_tdl_order(uuid, text), private.tdl_orders_to_send(),
  public.tdl_request_form(uuid), public.claim_tdl_order(uuid), public.finish_tdl_order(uuid, text), public.tdl_orders_to_send()
from public, anon, authenticated, service_role;
grant execute on function private.tdl_request_form(uuid), public.tdl_request_form(uuid) to authenticated;
grant execute on function
  private.claim_tdl_order(uuid), private.finish_tdl_order(uuid, text), private.tdl_orders_to_send(),
  public.claim_tdl_order(uuid), public.finish_tdl_order(uuid, text), public.tdl_orders_to_send()
to service_role;
