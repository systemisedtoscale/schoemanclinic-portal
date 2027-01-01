-- Follow-up reminders (the admin team's spreadsheet, replaced at Dr Schoeman's request, January 2027).
--
--   Who is due back, and when, already comes from "Follow up in" on the latest signed note, as on the admin
--   pipeline. This adds what the office did about it: who looks after it, the first and second reminder, the
--   answer and a comment, kept against the visit the follow-up is for. Once the patient books, the follow-up
--   is done by itself; after their next visit a new one starts.
--   PAs and admins record; doctors read; nurses, health coaches and patients do not. Nothing is sent from here,
--   and nothing is deleted.

create table public.follow_up_reminders (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments (id) on delete restrict,
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  owner_id uuid references public.staff_profiles (id) on delete restrict,
  first_reminder_on date,
  second_reminder_on date,
  outcome text check (outcome in ('interested', 'not_interested', 'no_answer')),
  comment text check (char_length(btrim(comment)) between 1 and 1000),
  updated_by uuid not null references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint follow_up_reminders_in_order check (second_reminder_on is null or (first_reminder_on is not null and second_reminder_on >= first_reminder_on))
);
comment on table public.follow_up_reminders is 'What the office did to bring a patient back after a visit: one row per visit, made the first time someone records something.';
comment on column public.follow_up_reminders.appointment_id is 'The visit the follow-up is for: the patient''s latest when it was recorded.';
comment on column public.follow_up_reminders.comment is 'Administrative only. Clinical detail belongs in the notes.';
create index follow_up_reminders_patient_idx on public.follow_up_reminders (patient_id);
create index follow_up_reminders_owner_idx on public.follow_up_reminders (owner_id);
create index follow_up_reminders_updated_by_idx on public.follow_up_reminders (updated_by);
create trigger follow_up_reminders_set_updated_at before update on public.follow_up_reminders
  for each row execute function private.set_updated_at();
create trigger follow_up_reminders_write_audit_log after insert or update or delete on public.follow_up_reminders
  for each row execute function private.write_audit_log();

alter table public.follow_up_reminders enable row level security;
alter table public.follow_up_reminders force row level security;
revoke all on table public.follow_up_reminders from public, anon, authenticated, service_role;
grant select on public.follow_up_reminders to authenticated;
create policy "Doctors, PAs and admins in scope read follow-up reminders" on public.follow_up_reminders
  for select to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  );
-- No write policy: set_follow_up_reminder is the only writer.

create function private.set_follow_up_reminder(_appointment uuid, _owner uuid, _first date, _second date, _outcome text, _comment text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff uuid := private.my_staff_id();
  patient uuid;
begin
  -- A visit that has taken place, of a current patient.
  select a.patient_id into patient from public.appointments a
  join public.patient_profiles p on p.id = a.patient_id and p.archived_at is null
  where a.id = _appointment and a.status in ('booked', 'confirmed', 'completed') and a.starts_at <= now();
  if staff is null or patient is null or not private.in_scope(patient)
    or not ((select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'You cannot change this follow-up.' using errcode = '42501';
  end if;
  if _first > private.london_today() or _second > private.london_today() then
    raise exception 'A reminder date cannot be in the future.' using errcode = '22023';
  end if;
  if _second is not null and (_first is null or _second < _first) then
    raise exception 'The second reminder comes after the first.' using errcode = '22023';
  end if;
  if _owner is not null and not exists (select 1 from public.staff_profiles s where s.id = _owner and s.active and s.archived_at is null) then
    raise exception 'Choose someone on the team.' using errcode = '22023';
  end if;
  insert into public.follow_up_reminders (appointment_id, patient_id, owner_id, first_reminder_on, second_reminder_on, outcome, comment, updated_by)
  values (_appointment, patient, _owner, _first, _second, _outcome, nullif(btrim(coalesce(_comment, '')), ''), staff)
  on conflict (appointment_id) do update
    set owner_id = excluded.owner_id, first_reminder_on = excluded.first_reminder_on, second_reminder_on = excluded.second_reminder_on,
      outcome = excluded.outcome, comment = excluded.comment, updated_by = excluded.updated_by;
end;
$$;
comment on function private.set_follow_up_reminder(uuid, uuid, date, date, text, text) is 'A PA or admin records the reminders, the answer and a comment for a follow-up.';
create function public.set_follow_up_reminder(_appointment uuid, _owner uuid, _first date, _second date, _outcome text, _comment text)
returns void language sql security invoker set search_path = ''
as $$ select private.set_follow_up_reminder(_appointment, _owner, _first, _second, _outcome, _comment); $$;
revoke all on function private.set_follow_up_reminder(uuid, uuid, date, date, text, text), public.set_follow_up_reminder(uuid, uuid, date, date, text, text)
  from public, anon, authenticated;
grant execute on function private.set_follow_up_reminder(uuid, uuid, date, date, text, text), public.set_follow_up_reminder(uuid, uuid, date, date, text, text)
  to authenticated;

-- Follow-ups due within two weeks or overdue, with nothing booked, and those recorded here whose patient has since
-- booked (for 60 days). Due dates are worked out as on the admin pipeline. Unlike its board, a follow-up more than
-- six months overdue stays here until the patient books or says no.
create function private.follow_up_reminder_list()
returns table (
  appointment_id uuid,
  patient_id uuid,
  patient_name text,
  last_seen_at timestamptz,
  last_type text,
  clinician_id uuid,
  due_on date,
  owner_id uuid,
  first_reminder_on date,
  second_reminder_on date,
  outcome text,
  comment text,
  next_starts_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'Only doctors, PAs and admins read follow-up reminders.' using errcode = '42501';
  end if;
  return query
  select v.id, p.id, p.first_name || ' ' || p.last_name, v.starts_at, v.type, v.clinician_id, d.due,
    r.owner_id, r.first_reminder_on, r.second_reminder_on, r.outcome, r.comment, x.starts_at
  from public.patient_profiles p
  join lateral (
    select a.id, a.starts_at, a.type, a.clinician_id from public.appointments a
    where a.patient_id = p.id and a.status in ('booked', 'confirmed', 'completed') and a.starts_at <= now()
    order by a.starts_at desc, a.id limit 1
  ) v on true
  left join lateral (
    select case when n.sections ->> 'follow_up_in' ~ '^[0-9]{1,2} (weeks|months)$' then n.sections ->> 'follow_up_in' end as follow_up
    from public.clinical_notes n
    where n.patient_id = p.id and n.status = 'signed' and n.archived_at is null
    order by n.signed_at desc nulls last limit 1
  ) s on true
  cross join lateral (
    select case when s.follow_up is not null then ((v.starts_at at time zone 'Europe/London') + s.follow_up::interval)::date end as due
  ) d
  left join lateral (
    select a.starts_at from public.appointments a
    where a.patient_id = p.id and a.status in ('booked', 'confirmed') and a.starts_at > now()
    order by a.starts_at limit 1
  ) x on true
  left join public.follow_up_reminders r on r.appointment_id = v.id
  where p.archived_at is null and private.in_scope(p.id)
    and (
      (x.starts_at is null and d.due <= private.london_today() + 14)
      or (x.starts_at is not null and r.updated_at > now() - interval '60 days')
    )
  order by d.due nulls last, p.last_name;
end;
$$;
comment on function private.follow_up_reminder_list() is 'Follow-ups to chase and those just booked, for doctors, PAs and admins. No note text beyond the due date.';
create function public.follow_up_reminder_list()
returns table (
  appointment_id uuid, patient_id uuid, patient_name text, last_seen_at timestamptz, last_type text, clinician_id uuid, due_on date,
  owner_id uuid, first_reminder_on date, second_reminder_on date, outcome text, comment text, next_starts_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from private.follow_up_reminder_list(); $$;
revoke all on function private.follow_up_reminder_list(), public.follow_up_reminder_list() from public, anon, authenticated;
grant execute on function private.follow_up_reminder_list(), public.follow_up_reminder_list() to authenticated;

-- Opening the admin lists is logged, as the admin pipeline and overview are: one row per view, no ids or content.
create function private.log_admin_lists_view()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  role_held public.app_role;
begin
  if actor is null or not ((select private.has_role('admin')) or (select private.has_role('pa')) or (select private.has_role('doctor'))) then
    raise exception 'You cannot open the admin lists.' using errcode = '42501';
  end if;
  select r.role into role_held from public.user_roles r
  where r.user_id = actor and r.role in ('admin', 'pa', 'doctor')
  order by array_position(array['admin', 'pa', 'doctor']::public.app_role[], r.role)
  limit 1;
  insert into public.audit_log (actor_id, actor_role, action, entity) values (actor, role_held, 'viewed', 'admin_lists');
end;
$$;
create function public.log_admin_lists_view()
returns void language sql security invoker set search_path = ''
as $$ select private.log_admin_lists_view(); $$;
revoke all on function private.log_admin_lists_view(), public.log_admin_lists_view() from public, anon, authenticated;
grant execute on function private.log_admin_lists_view(), public.log_admin_lists_view() to authenticated;
