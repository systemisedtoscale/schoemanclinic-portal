-- Exporting results as a PDF, for a doctor sending them to a colleague or a patient sending them to
-- their GP (Dr Schoeman's review, 9 December 2026). Every export is written to the activity log
-- before the file is made, never deduplicated, and the download is refused if the log cannot be
-- written. A doctor exports reviewed or released reports of a patient in their care; a patient, or a
-- guardian who can view, exports only released reports. The log holds report ids and a count, never values.

create function private.log_results_export(_patient uuid, _reports uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  role_held public.app_role;
  as_staff boolean;
begin
  if actor is null then
    raise exception 'You cannot export these results.' using errcode = '42501';
  end if;
  if _patient is null or _reports is null or cardinality(_reports) = 0 or cardinality(_reports) > 200 then
    raise exception 'That export cannot be logged.' using errcode = '22023';
  end if;

  select r.role into role_held
  from public.user_roles r
  where r.user_id = actor and r.role in ('doctor', 'nurse', 'pa', 'health_coach', 'admin')
  order by array_position(array['doctor', 'nurse', 'pa', 'health_coach', 'admin']::public.app_role[], r.role)
  limit 1;
  -- In the clinic, only doctors export, as only they have the button.
  as_staff := role_held = 'doctor' and private.in_scope(_patient);

  if not as_staff and not (_patient in (select private.my_patient_ids())) then
    raise exception 'You cannot export these results.' using errcode = '42501';
  end if;

  -- Every report must be this patient's; outside the clinic, only released ones.
  if exists (
    select 1 from unnest(_reports) as wanted(id)
    where not exists (
      select 1 from public.lab_reports l
      where l.id = wanted.id and l.patient_id = _patient
        and (case when as_staff then l.status in ('reviewed', 'released') else l.released_at is not null end)
    )
  ) then
    raise exception 'Those results cannot be exported.' using errcode = '22023';
  end if;

  insert into public.audit_log (actor_id, actor_role, action, entity, entity_id, metadata)
  values (
    actor,
    case when as_staff then role_held else 'patient'::public.app_role end,
    'exported',
    'lab_reports',
    _patient,
    jsonb_build_object('reports', to_jsonb(_reports), 'count', cardinality(_reports), 'by', case when as_staff then 'clinic' else 'patient' end)
  );
end;
$$;

create function public.log_results_export(_patient uuid, _reports uuid[])
returns void language sql security invoker set search_path = ''
as $$ select private.log_results_export(_patient, _reports); $$;

revoke all on function private.log_results_export(uuid, uuid[]), public.log_results_export(uuid, uuid[]) from public, anon, authenticated;
grant execute on function private.log_results_export(uuid, uuid[]), public.log_results_export(uuid, uuid[]) to authenticated;

comment on function public.log_results_export(uuid, uuid[]) is 'Logs a results PDF export before it is made. Staff in scope, or the patient or a viewing guardian for released reports only.';
