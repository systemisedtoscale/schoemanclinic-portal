-- The admin pipeline (Dr Schoeman's admin spreadsheet, 16 December 2026; built in Clinic Hub, 18 December 2026).
--
--   Every patient the PA or admin can open, placed in one stage worked out from what Clinic Hub already holds, so
--   nobody moves cards by hand: not yet booked, booked, bloods pending before the next appointment, seen in the last
--   two weeks, follow-up due (from the "Follow up in" of their latest signed note), or not seen for six months and
--   due an invitation. A patient between visits with nothing due is left off. Only what the office needs is
--   returned: no note text, no results.
--
--   Bloods reminders before an appointment gain one at six weeks, to the existing four, two and one.

create function private.admin_pipeline()
returns table (
  patient_id uuid,
  patient_name text,
  date_of_birth date,
  ghl_contact_id text,
  stage text,
  next_appointment_at timestamptz,
  next_appointment_type text,
  last_seen_at timestamptz,
  follow_up_in text,
  follow_up_due_on date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_role('pa') or private.has_role('admin')) then
    raise exception 'Only PAs and admins read the admin pipeline.' using errcode = '42501';
  end if;
  return query
  with base as (
    select p.id, p.first_name || ' ' || p.last_name as name, p.date_of_birth, p.ghl_contact_id,
      (select a.id from public.appointments a
        where a.patient_id = p.id and a.status in ('booked', 'confirmed') and a.starts_at > now()
        order by a.starts_at limit 1) as next_id,
      (select max(a.starts_at) from public.appointments a
        where a.patient_id = p.id and a.status in ('booked', 'confirmed', 'completed') and a.starts_at <= now()) as last_seen,
      (select case when n.sections ->> 'follow_up_in' ~ '^[0-9]{1,2} (weeks|months)$' then n.sections ->> 'follow_up_in' end
        from public.clinical_notes n
        where n.patient_id = p.id and n.status = 'signed' and n.archived_at is null
        order by n.signed_at desc nulls last limit 1) as follow_up
    from public.patient_profiles p
    where p.archived_at is null and private.in_scope(p.id)
  ), placed as (
    select b.*, a.starts_at as next_at, a.type as next_type,
      a.id is not null and coalesce(a.bloods_needed, t.needs_bloods, false) and not private.bloods_are_in(a.id) as bloods_pending,
      case when b.last_seen is not null and b.follow_up is not null
        then ((b.last_seen at time zone 'Europe/London') + b.follow_up::interval)::date end as due_on
    from base b
    left join public.appointments a on a.id = b.next_id
    left join public.appointment_types t on t.id = a.appointment_type_id
  )
  select x.id, x.name, x.date_of_birth, x.ghl_contact_id,
    case
      when x.next_id is not null and x.bloods_pending then 'bloods_pending'
      when x.next_id is not null then 'booked'
      when x.last_seen is null then 'not_booked'
      when x.last_seen > now() - interval '14 days' then 'seen'
      -- A follow-up set further out (12 months) is not an invitation case until it falls due.
      when x.last_seen < now() - interval '6 months' and (x.due_on is null or x.due_on < private.london_today()) then 'lapsed'
      when x.due_on is not null and x.due_on <= private.london_today() + 14 then 'follow_up_due'
    end,
    x.next_at, x.next_type, x.last_seen, x.follow_up, x.due_on
  from placed x
  where x.next_id is not null or x.last_seen is null or x.last_seen > now() - interval '14 days'
    or (x.due_on is not null and x.due_on <= private.london_today() + 14)
    or (x.last_seen < now() - interval '6 months' and (x.due_on is null or x.due_on < private.london_today()))
  order by x.next_at nulls last, x.name;
end;
$$;
comment on function private.admin_pipeline() is 'The admin pipeline: each patient in scope in one stage, for PAs and admins. No clinical content beyond the follow-up interval.';

create function public.admin_pipeline()
returns table (
  patient_id uuid, patient_name text, date_of_birth date, ghl_contact_id text, stage text,
  next_appointment_at timestamptz, next_appointment_type text, last_seen_at timestamptz, follow_up_in text, follow_up_due_on date
)
language sql stable security invoker set search_path = ''
as $$ select * from private.admin_pipeline(); $$;

revoke all on function private.admin_pipeline(), public.admin_pipeline() from public, anon, authenticated;
grant execute on function private.admin_pipeline(), public.admin_pipeline() to authenticated;

-- Bloods reminders: a first one six weeks before (29 to 42 days), as the admin spreadsheet asks.
alter table public.appointment_reminders drop constraint appointment_reminders_kind_check;
alter table public.appointment_reminders add constraint appointment_reminders_kind_check
  check (kind in ('bloods_6_weeks', 'bloods_4_weeks', 'bloods_2_weeks', 'bloods_1_week', 'team_bloods', 'three_days'));

create or replace function private.due_appointment_reminders()
returns table (appointment_id uuid, patient_id uuid, kind text, starts_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select u.appointment_id, u.patient_id, k.kind, u.starts_at
  from private.upcoming_appointments(42) u
  join (values
    ('bloods_6_weeks', 29, 42, true),
    ('bloods_4_weeks', 15, 28, true),
    ('bloods_2_weeks', 8, 14, true),
    ('bloods_1_week', 4, 7, true),
    ('team_bloods', 0, 7, true),
    ('three_days', 1, 3, false)
  ) as k (kind, first_day, last_day, for_bloods)
    on u.days between k.first_day and k.last_day
  where (not k.for_bloods or (u.needs_bloods and not u.bloods_in))
    and not exists (
      select 1 from public.appointment_reminders r
      where r.appointment_id = u.appointment_id and r.kind = k.kind and r.for_start = u.starts_at
    )
  order by u.starts_at, k.kind;
$$;

-- Who opened the pipeline, and who sent the six-month invitation tag to which patients, are written to the
-- activity log, as the admin overview is. Only patients the database places at "lapsed" can be logged as tagged.
create function private.log_admin_pipeline(_action text, _patients uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  role_held public.app_role;
begin
  if actor is null or not ((select private.has_role('admin')) or (select private.has_role('pa'))) then
    raise exception 'Only PAs and admins use the admin pipeline.' using errcode = '42501';
  end if;
  if _action not in ('viewed', 'tagged') or coalesce(array_length(_patients, 1), 0) > 2000 then
    raise exception 'Not a pipeline action.' using errcode = '22023';
  end if;
  select r.role into role_held from public.user_roles r
  where r.user_id = actor and r.role in ('admin', 'pa')
  order by array_position(array['admin', 'pa']::public.app_role[], r.role)
  limit 1;
  if _action = 'viewed' then
    insert into public.audit_log (actor_id, actor_role, action, entity) values (actor, role_held, 'viewed', 'admin_pipeline');
  else
    insert into public.audit_log (actor_id, actor_role, action, entity, entity_id, metadata)
    select actor, role_held, 'tagged', 'patient_profiles', x.patient_id, jsonb_build_object('tag', 'not-seen-6-months')
    from private.admin_pipeline() x
    where x.stage = 'lapsed' and x.patient_id = any(_patients);
  end if;
end;
$$;
create function public.log_admin_pipeline(_action text, _patients uuid[] default '{}')
returns void language sql security invoker set search_path = ''
as $$ select private.log_admin_pipeline(_action, _patients); $$;
revoke all on function private.log_admin_pipeline(text, uuid[]), public.log_admin_pipeline(text, uuid[]) from public, anon, authenticated;
grant execute on function private.log_admin_pipeline(text, uuid[]), public.log_admin_pipeline(text, uuid[]) to authenticated;
