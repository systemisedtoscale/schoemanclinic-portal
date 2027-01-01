-- What is missing before each visit, and what the team has done in Clinic Hub (call with Dr Schoeman,
-- 31 December 2026: patients arrived with no consent form, and results and invoices were not chased).

-- Each appointment in the next 14 days, with what the office still has to get. Yes or no only: no form
-- answers, no results. PAs and admins, as for the admin pipeline.
create function private.before_visit_checks()
returns table (
  appointment_id uuid,
  patient_id uuid,
  patient_name text,
  starts_at timestamptz,
  appointment_type text,
  consent_missing boolean,
  identity_unchecked boolean,
  bloods_missing boolean,
  results_waiting integer,
  unpaid integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'Only PAs and admins read the checks before a visit.' using errcode = '42501';
  end if;
  return query
  select a.id, p.id, p.first_name || ' ' || p.last_name, a.starts_at, a.type,
    r.id is null,
    r.id is not null and r.identity_checked_at is null,
    coalesce(a.bloods_needed, t.needs_bloods, false) and not private.bloods_are_in(a.id),
    (select count(*)::int from public.lab_reports l where l.patient_id = p.id and l.status <> 'released'),
    (select count(*)::int from public.patient_charges c where c.patient_id = p.id and c.status = 'sent')
      + (select count(*)::int from public.lab_orders o where o.patient_id = p.id and o.status = 'sent_to_patient')
  from public.appointments a
  join public.patient_profiles p on p.id = a.patient_id
  left join public.appointment_types t on t.id = a.appointment_type_id
  left join public.patient_registrations r on r.patient_id = p.id
  where a.status in ('booked', 'confirmed')
    and a.starts_at > now() and a.starts_at < now() + interval '14 days'
    and p.archived_at is null and private.in_scope(p.id)
  order by a.starts_at, p.last_name;
end;
$$;
comment on function private.before_visit_checks() is 'Appointments in the next 14 days and what is missing for each: consent, identity check, bloods, results not released, unpaid requests. PAs and admins. No clinical content.';

create function public.before_visit_checks()
returns table (
  appointment_id uuid, patient_id uuid, patient_name text, starts_at timestamptz, appointment_type text,
  consent_missing boolean, identity_unchecked boolean, bloods_missing boolean, results_waiting integer, unpaid integer
)
language sql stable security invoker set search_path = ''
as $$ select * from private.before_visit_checks(); $$;

-- Each current team member: last sign-in, last thing done on a record, and how much. Counts only, from the
-- activity log, which holds no clinical value. Admins.
create function private.staff_activity()
returns table (
  staff_id uuid,
  full_name text,
  clinical_role public.staff_role,
  last_sign_in_at timestamptz,
  last_action_at timestamptz,
  actions_today integer,
  actions_week integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.has_role('admin')) then
    raise exception 'Only an admin can read the team''s activity.' using errcode = '42501';
  end if;
  return query
  select s.id, p.full_name, s.clinical_role, u.last_sign_in_at,
    (select max(l.created_at) from public.audit_log l where l.actor_id = s.user_id),
    (select count(*)::int from public.audit_log l
      where l.actor_id = s.user_id and l.created_at >= private.london_today()::timestamp at time zone 'Europe/London'),
    (select count(*)::int from public.audit_log l
      where l.actor_id = s.user_id and l.created_at >= now() - interval '7 days')
  from public.staff_profiles s
  join public.profiles p on p.id = s.user_id
  join auth.users u on u.id = s.user_id
  where s.active and s.archived_at is null and p.status <> 'suspended'
  order by p.full_name;
end;
$$;
comment on function private.staff_activity() is 'For admins: each current team member''s last sign-in, last recorded action, and how many actions today and in the last seven days.';

create function public.staff_activity()
returns table (
  staff_id uuid, full_name text, clinical_role public.staff_role, last_sign_in_at timestamptz,
  last_action_at timestamptz, actions_today integer, actions_week integer
)
language sql stable security invoker set search_path = ''
as $$ select * from private.staff_activity(); $$;

revoke all on function private.before_visit_checks(), public.before_visit_checks(), private.staff_activity(), public.staff_activity() from public, anon, authenticated;
grant execute on function private.before_visit_checks(), public.before_visit_checks(), private.staff_activity(), public.staff_activity() to authenticated;
