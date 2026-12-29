-- The assistant fills the boxes of a note from a call's transcript (Dr Schoeman's review, 29 December 2026).
-- The only change is one more kind the assistant log accepts: 'fill_note'. Same rules as the other uses that
-- read about a patient: clinicians only (doctor, nurse, longevity coach), the patient in the caller's scope,
-- every use written to audit_log. The text is de-identified before it leaves Clinic Hub (lib/letters/redact.ts).

create or replace function private.log_ai_use(_kind text, _patient uuid, _model text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  role_held public.app_role;
begin
  if actor is null or private.my_staff_id() is null then
    raise exception 'Only the clinic team uses the assistant.' using errcode = '42501';
  end if;
  if _kind not in ('ask_record', 'ask_panel', 'ask_library', 'suggest_follow_up', 'review_record', 'fill_note') then
    raise exception 'That is not a use of the assistant.' using errcode = '22023';
  end if;
  if _kind <> 'ask_library' and not private.is_clinician() then
    raise exception 'Only doctors, nurses and longevity coaches ask about patients.' using errcode = '42501';
  end if;
  if _kind = 'review_record' and not (select private.has_role('doctor')) then
    raise exception 'Only doctors review a whole record with the assistant.' using errcode = '42501';
  end if;
  if _kind = 'fill_note' and _patient is null then
    raise exception 'Filling a note needs a patient.' using errcode = '22023';
  end if;
  if _patient is not null and not private.in_scope(_patient) then
    raise exception 'You cannot open this record.' using errcode = '42501';
  end if;
  select r.role into role_held from public.user_roles r
  where r.user_id = actor and r.role in ('doctor', 'nurse', 'pa', 'health_coach', 'admin')
  order by array_position(array['doctor', 'nurse', 'pa', 'health_coach', 'admin']::public.app_role[], r.role) limit 1;
  insert into public.audit_log (actor_id, actor_role, action, entity, entity_id, metadata)
  values (actor, role_held, 'asked_assistant', case when _patient is null then 'clinic' else 'patient_profiles' end, _patient,
    jsonb_build_object('kind', _kind, 'service', 'anthropic', 'model', left(coalesce(_model, ''), 60)));
end;
$$;
