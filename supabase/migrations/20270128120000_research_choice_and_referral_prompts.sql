-- The research choice, and referrals mentioned in a recorded call (Dr Schoeman, 31 December 2026).
--
--   1. Research: none, anonymised only, or anonymised and named. 'research' keeps its meaning exactly,
--      anonymised research, so every earlier answer and every research figure stands. 'research_named' is
--      separate, and nobody has it until they choose it. A clinician can record the choice a patient gives in
--      person; who recorded each choice is kept.
--   2. referral_prompts: a recorded call mentioned referring the patient to a speciality. Only a pointer for
--      the doctor, who starts a referral letter from it or dismisses it. Nothing is written, signed or sent.

-- 1. The research choice ----------------------------------------------------------------------------------------

alter table public.consents
  add column recorded_by uuid default auth.uid() references public.profiles (id) on delete restrict,
  add column in_person boolean not null default false,
  add constraint consents_in_person_has_recorder check (not in_person or recorded_by is not null);
comment on column public.consents.recorded_by is 'Who made the change: the patient, their guardian, or the clinician they told. Empty on choices made before this was kept.';
comment on column public.consents.in_person is 'The patient gave this choice in person and a clinician recorded it.';
comment on column public.consents.consent_type is 'research: anonymised research only. research_named: also research that keeps the name; it counts only when recorded together with a yes to research (the same changed_at).';
create index consents_recorded_by_idx on public.consents (recorded_by);

-- Named research is only ever recorded with its pair, by the function below.
alter policy "Patients and guardians who can act add consents" on public.consents
  with check (private.can_act_for(patient_id) and consent_type <> 'research_named');

-- Named research stays shut here, not only on the screens, until the clinic's legal reviewer approves the
-- wording. Then, in the SQL editor, with RESEARCH_NAMED_ENABLED in Vercel:
--   update private.research_settings set named_offered = true;
create table private.research_settings (
  only_row boolean primary key default true check (only_row),
  named_offered boolean not null default false
);
comment on table private.research_settings is 'Whether named research is offered. One row, never exposed through the Data API.';
insert into private.research_settings default values;
revoke all on private.research_settings from public, anon, authenticated, service_role;

create function private.set_research_choice(_patient uuid, _choice text, _version text, _in_person boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  at timestamptz := clock_timestamp();
  was_named boolean;
begin
  if me is null or _in_person is null then
    raise exception 'You cannot record this choice.' using errcode = '42501';
  end if;
  if _in_person then
    if not ((private.has_role('doctor') or private.has_role('nurse') or private.has_role('health_coach')) and private.in_scope(_patient)) then
      raise exception 'Only doctors, nurses and health coaches record a patient''s research choice.' using errcode = '42501';
    end if;
  elsif not coalesce(private.can_act_for(_patient), false) then
    raise exception 'You cannot record this choice.' using errcode = '42501';
  end if;
  if _choice is null or _choice not in ('none', 'anonymised', 'named') then
    raise exception 'Choose one of the research options.' using errcode = '22023';
  end if;
  if _choice = 'named' and not coalesce((select s.named_offered from private.research_settings s), false) then
    raise exception 'Named research is not offered yet.' using errcode = '42501';
  end if;
  -- A yes recorded by staff must not undo the patient's own latest no, whatever staff have recorded since:
  -- they say yes again on their privacy page. Named research needs neither answer to be no.
  if _in_person and exists (
    select 1 from (
      select distinct on (c.consent_type) c.consent_type, c.granted from public.consents c
      where c.patient_id = _patient and not c.in_person
        and ((c.consent_type = 'research' and _choice <> 'none') or (c.consent_type = 'research_named' and _choice = 'named'))
      order by c.consent_type, c.changed_at desc, c.created_at desc
    ) own where not own.granted
  ) then
    raise exception 'This patient said no themselves, so only they can change it.' using errcode = 'P0001', hint = 'patient_said_no';
  end if;
  if char_length(btrim(coalesce(_version, ''))) not between 1 and 40 then
    raise exception 'The version of the wording is missing.' using errcode = '22023';
  end if;
  -- Always later than the last answer, so the newest one wins even within the same instant.
  select greatest(at, max(c.changed_at) + interval '1 microsecond') into at
  from public.consents c where c.patient_id = _patient and c.consent_type in ('research', 'research_named');
  select c.granted into was_named from public.consents c
  where c.patient_id = _patient and c.consent_type = 'research_named'
  order by c.changed_at desc, c.created_at desc limit 1;

  insert into public.consents (patient_id, consent_type, version, granted, changed_at, recorded_by, in_person)
  values (_patient, 'research', btrim(_version), _choice <> 'none', at, me, _in_person);
  -- A "no" to named research is written only for someone who had said yes: others were never asked.
  if _choice = 'named' or coalesce(was_named, false) then
    insert into public.consents (patient_id, consent_type, version, granted, changed_at, recorded_by, in_person)
    values (_patient, 'research_named', btrim(_version), _choice = 'named', at, me, _in_person);
  end if;
end;
$$;
comment on function private.set_research_choice(uuid, text, text, boolean) is 'Records none, anonymised or named research: by the patient or a guardian who can act, or by a clinician told in person.';

create function public.set_research_choice(_patient uuid, _choice text, _version text, _in_person boolean)
returns void language sql volatile security invoker set search_path = ''
as $$ select private.set_research_choice(_patient, _choice, _version, _in_person); $$;
revoke all on function private.set_research_choice(uuid, text, text, boolean), public.set_research_choice(uuid, text, text, boolean)
  from public, anon, authenticated;
grant execute on function private.set_research_choice(uuid, text, text, boolean), public.set_research_choice(uuid, text, text, boolean)
  to authenticated;

-- 2. Referrals mentioned in a recorded call ---------------------------------------------------------------------

create table public.referral_prompts (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  note_id uuid not null references public.clinical_notes (id) on delete restrict,
  -- The keys of lib/letters/specialities.ts. A fixed list, so no words from the call can be kept here.
  speciality text not null check (speciality in (
    'allergy', 'breast', 'cardiology', 'dermatology', 'dietetics', 'endocrinology', 'ent', 'fertility',
    'gastroenterology', 'genetics', 'gynaecology', 'haematology', 'nephrology', 'neurology', 'oncology',
    'ophthalmology', 'orthopaedics', 'pain', 'physiotherapy', 'psychiatry', 'psychology', 'respiratory',
    'rheumatology', 'sleep', 'urology', 'vascular'
  )),
  letter_id uuid references public.letters (id) on delete restrict,
  created_at timestamptz not null default now(),
  dismissed_at timestamptz,
  constraint referral_prompts_once_per_note unique (note_id, speciality)
);
comment on table public.referral_prompts is 'A recorded call mentioned referring the patient to this speciality. A pointer for the doctor, who starts a letter or dismisses it. Holds no words from the call.';
comment on column public.referral_prompts.letter_id is 'The referral letter a doctor started from it. If that draft is discarded, the prompt shows again.';
create index referral_prompts_patient_idx on public.referral_prompts (patient_id, created_at desc);
create index referral_prompts_letter_idx on public.referral_prompts (letter_id);
create trigger referral_prompts_write_audit_log after insert or update or delete on public.referral_prompts
  for each row execute function private.write_audit_log();

alter table public.referral_prompts enable row level security;
alter table public.referral_prompts force row level security;
revoke all on table public.referral_prompts from public, anon, authenticated, service_role;
grant select on public.referral_prompts to authenticated;
grant update (letter_id, dismissed_at) on public.referral_prompts to authenticated;

create policy "Doctors in scope read referral prompts" on public.referral_prompts
  for select to authenticated
  using ((select private.has_role('doctor')) and private.in_scope(patient_id));
create policy "Doctors in scope act on referral prompts not dismissed" on public.referral_prompts
  for update to authenticated
  using ((select private.has_role('doctor')) and private.in_scope(patient_id) and dismissed_at is null)
  with check (
    (select private.has_role('doctor')) and private.in_scope(patient_id)
    and (letter_id is null or exists (
      select 1 from public.letters l
      where l.id = letter_id and l.patient_id = referral_prompts.patient_id and l.kind = 'referral'
    ))
  );

create function private.save_referral_prompts(_recording uuid, _specialities text[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  added integer;
begin
  -- Names the job, as the audit log refuses a server change by nobody.
  perform set_config('app.system_actor', 'transcription', true);
  insert into public.referral_prompts (patient_id, note_id, speciality)
  select r.patient_id, r.note_id, s.speciality
  from public.call_recordings r, (select distinct unnest(_specialities) as speciality) s
  where r.id = _recording and r.status = 'transcribed' and r.note_id is not null
  on conflict (note_id, speciality) do nothing;
  get diagnostics added = row_count;
  return added;
end;
$$;
comment on function private.save_referral_prompts(uuid, text[]) is 'Service role: the specialities a recorded call mentioned referring the patient to, each once for its note.';

create function public.save_referral_prompts(_recording uuid, _specialities text[])
returns integer language sql volatile security invoker set search_path = ''
as $$ select private.save_referral_prompts(_recording, _specialities); $$;
revoke all on function private.save_referral_prompts(uuid, text[]), public.save_referral_prompts(uuid, text[])
  from public, anon, authenticated;
grant execute on function private.save_referral_prompts(uuid, text[]), public.save_referral_prompts(uuid, text[])
  to service_role;
