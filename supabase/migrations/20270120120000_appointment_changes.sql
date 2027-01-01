-- Moved and cancelled appointments (the admin team's spreadsheet, replaced at Dr Schoeman's request, January 2027).
--
--   A move overwrites the booking's time, and the audit log names only the columns changed, so the time a
--   booking left was kept nowhere. Each move or cancellation now writes one row by itself: the time and
--   clinician it left, where it went, who did it and when. What the booking still holds (its type, length
--   and format) is read from the booking, never copied. The office adds the reason, when they contacted the
--   patient, and a comment.
--   PAs and admins keep the list; doctors read it; nurses, health coaches and patients do not. Rows are
--   archived, never deleted. The comment is administrative: clinical detail belongs in the notes.
--   Changes made before this migration are not in the list.

create table public.appointment_changes (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments (id) on delete restrict,
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  kind text not null check (kind in ('moved', 'cancelled')),
  from_starts_at timestamptz not null,
  from_clinician_id uuid references public.staff_profiles (id) on delete restrict,
  to_starts_at timestamptz,
  to_clinician_id uuid references public.staff_profiles (id) on delete restrict,
  changed_by uuid references public.profiles (id) on delete restrict,
  changed_at timestamptz not null default now(),
  reason text check (char_length(btrim(reason)) between 1 and 300),
  contacted_on date,
  comment text check (char_length(btrim(comment)) between 1 and 1000),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint appointment_changes_moved_has_new_time check ((kind = 'moved') = (to_starts_at is not null))
);
comment on table public.appointment_changes is 'Each time a booking was moved or cancelled: the time it left, who changed it and when. Written by a trigger on appointments; the office adds the reason, contact and comment.';
comment on column public.appointment_changes.changed_by is 'Who moved or cancelled it. Empty when a background job did.';
comment on column public.appointment_changes.comment is 'Administrative only. Clinical detail belongs in the notes.';
comment on column public.appointment_changes.archived_at is 'Set when the office has nothing more to do about it.';
create index appointment_changes_appointment_idx on public.appointment_changes (appointment_id);
create index appointment_changes_patient_idx on public.appointment_changes (patient_id);
create index appointment_changes_from_clinician_idx on public.appointment_changes (from_clinician_id, from_starts_at);
create index appointment_changes_to_clinician_idx on public.appointment_changes (to_clinician_id);
create index appointment_changes_changed_by_idx on public.appointment_changes (changed_by);
create index appointment_changes_changed_at_idx on public.appointment_changes (changed_at desc);
create trigger appointment_changes_set_updated_at before update on public.appointment_changes
  for each row execute function private.set_updated_at();
create trigger appointment_changes_write_audit_log after insert or update or delete on public.appointment_changes
  for each row execute function private.write_audit_log();

alter table public.appointment_changes enable row level security;
alter table public.appointment_changes force row level security;
revoke all on table public.appointment_changes from public, anon, authenticated, service_role;
grant select on public.appointment_changes to authenticated;
grant update (reason, contacted_on, comment, archived_at) on public.appointment_changes to authenticated;

create policy "Doctors, PAs and admins in scope read appointment changes" on public.appointment_changes
  for select to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  );
create policy "PAs and admins in scope follow up appointment changes" on public.appointment_changes
  for update to authenticated
  using (((select private.has_role('pa')) or (select private.has_role('admin'))) and private.in_scope(patient_id))
  with check (((select private.has_role('pa')) or (select private.has_role('admin'))) and private.in_scope(patient_id));
-- No insert policy: the trigger below is the only writer.

create function private.note_appointment_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status not in ('booked', 'confirmed') then
    return null;
  end if;
  if new.status = 'cancelled' then
    insert into public.appointment_changes (appointment_id, patient_id, kind, from_starts_at, from_clinician_id, changed_by, reason)
    values (new.id, new.patient_id, 'cancelled', old.starts_at, old.clinician_id, (select auth.uid()),
      nullif(btrim(left(coalesce(current_setting('app.change_reason', true), ''), 300)), ''));
  elsif new.status in ('booked', 'confirmed')
    and (new.starts_at is distinct from old.starts_at or new.clinician_id is distinct from old.clinician_id) then
    insert into public.appointment_changes (appointment_id, patient_id, kind, from_starts_at, from_clinician_id, to_starts_at, to_clinician_id, changed_by)
    values (new.id, new.patient_id, 'moved', old.starts_at, old.clinician_id, new.starts_at, new.clinician_id, (select auth.uid()));
  end if;
  return null;
end;
$$;
comment on function private.note_appointment_change() is 'Trigger: keeps the time a live booking left when it is moved or cancelled, by whichever route.';
revoke all on function private.note_appointment_change() from public, anon, authenticated;
create trigger appointments_note_change after update of status, starts_at, clinician_id on public.appointments
  for each row execute function private.note_appointment_change();

-- Cancelling takes an optional reason. Who may cancel is unchanged. The new argument makes a new signature,
-- so the old functions go; calls with one argument still work.
drop function public.cancel_appointment(uuid);
drop function private.cancel_appointment(uuid);
create function private.cancel_appointment(_appointment uuid, _reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = _appointment for update;
  if not found or not private.in_scope(a.patient_id) then
    raise exception 'You cannot cancel this appointment.' using errcode = '42501';
  end if;
  if a.status not in ('booked', 'confirmed') then
    raise exception 'This appointment is not open.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(_reason, ''))) > 300 then
    raise exception 'Keep the reason to 300 characters or fewer.' using errcode = '22023';
  end if;
  -- Read by note_appointment_change, then cleared so it can never label another change.
  perform set_config('app.change_reason', btrim(coalesce(_reason, '')), true);
  update public.appointments set status = 'cancelled' where id = _appointment;
  perform set_config('app.change_reason', '', true);
end;
$$;
comment on function private.cancel_appointment(uuid, text) is 'Staff in scope cancel an appointment, with a reason if they give one. Patients contact the team instead.';
create function public.cancel_appointment(_appointment uuid, _reason text default null)
returns void language sql security invoker set search_path = ''
as $$ select private.cancel_appointment(_appointment, _reason); $$;
revoke all on function private.cancel_appointment(uuid, text), public.cancel_appointment(uuid, text) from public, anon, authenticated;
grant execute on function private.cancel_appointment(uuid, text), public.cancel_appointment(uuid, text) to authenticated;

-- The list, with what the booking holds today and the patient's next booking after the change. Everything from
-- the last 60 days, every cancellation still without a new booking, and any change that freed a time still to come.
create function private.appointment_change_list()
returns table (
  id uuid,
  appointment_id uuid,
  patient_id uuid,
  patient_name text,
  kind text,
  appointment_type text,
  duration_min integer,
  format public.appointment_format,
  from_starts_at timestamptz,
  from_clinician_id uuid,
  to_starts_at timestamptz,
  to_clinician_id uuid,
  changed_at timestamptz,
  changed_by_name text,
  reason text,
  contacted_on date,
  comment text,
  archived_at timestamptz,
  next_starts_at timestamptz,
  next_type text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'Only doctors, PAs and admins read moved and cancelled appointments.' using errcode = '42501';
  end if;
  return query
  select c.id, c.appointment_id, c.patient_id, p.first_name || ' ' || p.last_name, c.kind, a.type, a.duration_min, a.format,
    c.from_starts_at, c.from_clinician_id, c.to_starts_at, c.to_clinician_id, c.changed_at, u.full_name,
    c.reason, c.contacted_on, c.comment, c.archived_at, n.starts_at, n.type
  from public.appointment_changes c
  join public.appointments a on a.id = c.appointment_id
  join public.patient_profiles p on p.id = c.patient_id
  left join public.profiles u on u.id = c.changed_by
  left join lateral (
    select x.starts_at, x.type from public.appointments x
    where x.patient_id = c.patient_id and x.status in ('booked', 'confirmed', 'completed') and x.starts_at > c.changed_at
    order by x.starts_at limit 1
  ) n on true
  where p.archived_at is null and private.in_scope(c.patient_id)
    and (
      c.changed_at > now() - interval '60 days'
      or c.from_starts_at > now()
      or (c.kind = 'cancelled' and c.archived_at is null and n.starts_at is null)
    )
  order by c.changed_at desc;
end;
$$;
comment on function private.appointment_change_list() is 'Moved and cancelled appointments for doctors, PAs and admins, with the patient''s next booking after the change. No clinical content.';
create function public.appointment_change_list()
returns table (
  id uuid, appointment_id uuid, patient_id uuid, patient_name text, kind text, appointment_type text, duration_min integer,
  format public.appointment_format, from_starts_at timestamptz, from_clinician_id uuid, to_starts_at timestamptz, to_clinician_id uuid,
  changed_at timestamptz, changed_by_name text, reason text, contacted_on date, comment text, archived_at timestamptz,
  next_starts_at timestamptz, next_type text
)
language sql stable security invoker set search_path = ''
as $$ select * from private.appointment_change_list(); $$;
revoke all on function private.appointment_change_list(), public.appointment_change_list() from public, anon, authenticated;
grant execute on function private.appointment_change_list(), public.appointment_change_list() to authenticated;
