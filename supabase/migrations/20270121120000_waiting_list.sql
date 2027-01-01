-- The waiting list for a different time (the admin team's spreadsheet, replaced at Dr Schoeman's request, January 2027).
--
--   A patient who wants an earlier or later time than the one they have, or the first time that comes up. An
--   entry points at the current booking, so its time, type, length and bloods are read live. Staff record when
--   they contacted the patient, the time offered, and the answer. Nothing is sent to anyone from here.
--   An entry closes by itself when its booking moves to another time, or, where there is no live booking behind
--   it, when the patient is booked with the clinician they were waiting for. Closing is the archive: no row
--   is deleted and a closed one is not changed again.
--   PAs and admins keep the list; doctors read it; nurses, health coaches and patients do not.

create table public.waiting_list (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  appointment_id uuid references public.appointments (id) on delete restrict,
  clinician_id uuid references public.staff_profiles (id) on delete restrict,
  format public.appointment_format,
  wants text not null check (wants in ('earlier', 'later', 'any')),
  priority text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  duration_min integer check (duration_min between 5 and 480),
  comment text check (char_length(btrim(comment)) between 1 and 1000),
  contacted_on date,
  offered_starts_at timestamptz,
  offered_clinician_id uuid references public.staff_profiles (id) on delete restrict,
  response text check (response in ('accepted', 'declined')),
  added_by uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_reason text check (closed_reason in ('moved', 'booked', 'removed')),
  constraint waiting_list_closed_has_reason check ((closed_at is null) = (closed_reason is null)),
  constraint waiting_list_earlier_or_later_than_a_booking check (wants = 'any' or appointment_id is not null),
  constraint waiting_list_answer_to_an_offer check (response is null or offered_starts_at is not null),
  constraint waiting_list_offer_names_clinician check (offered_clinician_id is null or offered_starts_at is not null)
);
comment on table public.waiting_list is 'Patients who want a different appointment time. Kept by PAs and admins; closed, never deleted.';
comment on column public.waiting_list.appointment_id is 'The booking they have now, if any. Its time, type and length are read from it.';
comment on column public.waiting_list.clinician_id is 'Who they want to see. Empty for any doctor.';
comment on column public.waiting_list.format is 'How they want to be seen. Empty for no preference.';
comment on column public.waiting_list.duration_min is 'How long they need, where there is no current booking to read it from.';
comment on column public.waiting_list.comment is 'Administrative only. Clinical detail belongs in the notes.';
comment on column public.waiting_list.closed_reason is 'moved or booked: closed by Clinic Hub. removed: taken off by the office.';
create index waiting_list_patient_idx on public.waiting_list (patient_id);
create index waiting_list_appointment_idx on public.waiting_list (appointment_id);
create index waiting_list_clinician_idx on public.waiting_list (clinician_id);
create index waiting_list_offered_clinician_idx on public.waiting_list (offered_clinician_id);
create index waiting_list_added_by_idx on public.waiting_list (added_by);
-- Nobody waits twice for the same thing.
create unique index waiting_list_one_open_per_booking on public.waiting_list (appointment_id)
  where closed_at is null and appointment_id is not null;
create unique index waiting_list_one_open_without_booking on public.waiting_list (patient_id, clinician_id) nulls not distinct
  where closed_at is null and appointment_id is null;
create trigger waiting_list_set_updated_at before update on public.waiting_list
  for each row execute function private.set_updated_at();
create trigger waiting_list_write_audit_log after insert or update or delete on public.waiting_list
  for each row execute function private.write_audit_log();

alter table public.waiting_list enable row level security;
alter table public.waiting_list force row level security;
revoke all on table public.waiting_list from public, anon, authenticated, service_role;
grant select on public.waiting_list to authenticated;
grant insert (patient_id, appointment_id, clinician_id, format, wants, priority, duration_min, comment) on public.waiting_list to authenticated;
grant update (clinician_id, format, wants, priority, duration_min, comment, contacted_on, offered_starts_at, offered_clinician_id, response, closed_at, closed_reason)
  on public.waiting_list to authenticated;

create policy "Doctors, PAs and admins in scope read the waiting list" on public.waiting_list
  for select to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  );
create policy "PAs and admins in scope add to the waiting list" on public.waiting_list
  for insert to authenticated
  with check (
    ((select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
    -- The booking must be this patient's own, and still to come.
    and (
      appointment_id is null
      or exists (
        select 1 from public.appointments a
        where a.id = waiting_list.appointment_id and a.patient_id = waiting_list.patient_id
          and a.status in ('booked', 'confirmed') and a.starts_at > now()
      )
    )
  );
create policy "PAs and admins in scope change open waiting list entries" on public.waiting_list
  for update to authenticated
  using (
    ((select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
    and closed_at is null
  )
  with check (
    ((select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
    -- Only Clinic Hub says an entry closed because of a booking.
    and (closed_reason is null or closed_reason = 'removed')
  );

create function private.close_waiting_list()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status in ('booked', 'confirmed') and new.starts_at > now() then
      -- A new booking answers an entry with no booking behind it, or whose booking was cancelled or has passed.
      update public.waiting_list w set closed_at = now(), closed_reason = 'booked'
      where w.patient_id = new.patient_id and w.closed_at is null
        and (
          w.clinician_id = new.clinician_id
          or (w.clinician_id is null and exists (select 1 from public.staff_profiles s where s.id = new.clinician_id and s.clinical_role = 'doctor'))
        )
        and (
          w.appointment_id is null
          or exists (select 1 from public.appointments a where a.id = w.appointment_id and (a.status = 'cancelled' or a.starts_at <= now()))
        );
    end if;
  elsif new.status in ('booked', 'confirmed') and new.starts_at is distinct from old.starts_at then
    update public.waiting_list w set closed_at = now(), closed_reason = 'moved'
    where w.appointment_id = new.id and w.closed_at is null
      -- Moved the other way, they are still waiting.
      and (w.wants = 'any' or (w.wants = 'earlier' and new.starts_at < old.starts_at) or (w.wants = 'later' and new.starts_at > old.starts_at));
  elsif new.status = 'cancelled' and old.status in ('booked', 'confirmed') then
    -- Booked the new time first, then cancelled the old one.
    update public.waiting_list w set closed_at = now(), closed_reason = 'booked'
    where w.appointment_id = new.id and w.closed_at is null
      and exists (
        select 1 from public.appointments b
        where b.patient_id = new.patient_id and b.id <> new.id
          and b.status in ('booked', 'confirmed') and b.starts_at > now() and b.created_at >= w.created_at
          and (
            b.clinician_id = w.clinician_id
            or (w.clinician_id is null and exists (select 1 from public.staff_profiles s where s.id = b.clinician_id and s.clinical_role = 'doctor'))
          )
      );
  end if;
  return null;
end;
$$;
comment on function private.close_waiting_list() is 'Trigger: takes a patient off the waiting list once they have the new time, by whichever route it was booked.';
revoke all on function private.close_waiting_list() from public, anon, authenticated;
create trigger appointments_close_waiting_list after insert or update of status, starts_at on public.appointments
  for each row execute function private.close_waiting_list();

-- The open entries, with the current booking and whether its bloods are in. bloods is null where none are needed.
create function private.open_waiting_list()
returns table (
  id uuid,
  patient_id uuid,
  patient_name text,
  appointment_id uuid,
  current_status public.appt_status,
  current_starts_at timestamptz,
  current_type text,
  current_clinician_id uuid,
  current_format public.appointment_format,
  duration_min integer,
  bloods_in boolean,
  clinician_id uuid,
  format public.appointment_format,
  wants text,
  priority text,
  comment text,
  contacted_on date,
  offered_starts_at timestamptz,
  offered_clinician_id uuid,
  response text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'Only doctors, PAs and admins read the waiting list.' using errcode = '42501';
  end if;
  return query
  select w.id, w.patient_id, p.first_name || ' ' || p.last_name, w.appointment_id, a.status, a.starts_at, a.type, a.clinician_id, a.format,
    coalesce(a.duration_min, w.duration_min),
    case when coalesce(a.bloods_needed, t.needs_bloods, false) then private.bloods_are_in(a.id) end,
    w.clinician_id, w.format, w.wants, w.priority, w.comment, w.contacted_on, w.offered_starts_at, w.offered_clinician_id, w.response, w.created_at
  from public.waiting_list w
  join public.patient_profiles p on p.id = w.patient_id
  left join public.appointments a on a.id = w.appointment_id
  left join public.appointment_types t on t.id = a.appointment_type_id
  where w.closed_at is null and p.archived_at is null and private.in_scope(w.patient_id)
  order by array_position(array['high', 'medium', 'low'], w.priority), w.created_at;
end;
$$;
comment on function private.open_waiting_list() is 'Who is waiting for a different time, most urgent first, for doctors, PAs and admins. Bloods are yes or no only.';
create function public.open_waiting_list()
returns table (
  id uuid, patient_id uuid, patient_name text, appointment_id uuid, current_status public.appt_status, current_starts_at timestamptz,
  current_type text, current_clinician_id uuid, current_format public.appointment_format, duration_min integer, bloods_in boolean,
  clinician_id uuid, format public.appointment_format, wants text, priority text, comment text, contacted_on date,
  offered_starts_at timestamptz, offered_clinician_id uuid, response text, created_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from private.open_waiting_list(); $$;
revoke all on function private.open_waiting_list(), public.open_waiting_list() from public, anon, authenticated;
grant execute on function private.open_waiting_list(), public.open_waiting_list() to authenticated;
