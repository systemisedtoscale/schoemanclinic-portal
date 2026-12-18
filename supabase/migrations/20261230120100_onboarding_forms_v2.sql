-- Registration and consent, December 2026 (Dr Schoeman, 16 and 17 December 2026): the clinic's new form, with a
-- preferred name, sharing with the GP, other specialists, how they heard about us, a payment card agreement, a choice
-- about news, and a drawn signature in place of a tick box. "What have you already tried" moves to the medical
-- questionnaire. The medical history questionnaire follows registration, once per patient.

-- 1. Registration ------------------------------------------------------------------------------------------

alter table public.patient_registrations alter column already_tried drop not null;
alter table public.patient_registrations
  add column preferred_name text check (char_length(preferred_name) <= 80),
  add column gp_sharing text check (gp_sharing in ('yes', 'no', 'ask')),
  add column other_specialists text check (char_length(other_specialists) <= 1000),
  add column heard_about text check (char_length(heard_about) <= 80),
  add column referred_by text check (char_length(referred_by) <= 200),
  add column card_agreed boolean not null default false,
  add column signature_png text check (signature_png ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' and char_length(signature_png) <= 400000),
  add column signed_name text check (char_length(btrim(signed_name)) between 1 and 200),
  add column signed_on date;
comment on column public.patient_registrations.gp_sharing is 'May the clinic share letters and results with the GP: yes, no, or ask each time.';
comment on column public.patient_registrations.signature_png is 'The signature the patient, or the guardian acting for them, drew on the consent, as a PNG data URL. Empty on forms before December 2026.';
comment on column public.patient_registrations.whatsapp_consent is 'On forms before December 2026, the patient''s WhatsApp consent. From December 2026, true because the terms state care contact by WhatsApp: a contractual basis, not consent.';
comment on column public.patient_registrations.card_agreed is 'The patient agreed to register a payment card as a condition of booking.';

create or replace function private.submit_registration(_d jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.patient_profiles;
  reg uuid;
  who uuid := (select auth.uid());
  path text := btrim(coalesce(_d ->> 'identity_path', ''));
  sex_given text := nullif(btrim(coalesce(_d ->> 'sex', '')), '');
  email_line text;
  answers jsonb;
  address_text text;
  target uuid;
  for_other boolean;
  completed text;
begin
  target := private.try_uuid(_d ->> 'patient_id');
  if target is null then
    select * into p from public.patient_profiles where user_id = who and archived_at is null for update;
  else
    select * into p from public.patient_profiles where id = target and archived_at is null and private.may_complete_registration(id) for update;
  end if;
  if p.id is null and target is null then
    raise exception 'Only a patient can complete this form for themselves.' using errcode = '42501';
  elsif p.id is null then
    raise exception 'Only a patient, or a guardian who can act for them, can complete this form.' using errcode = '42501';
  end if;
  for_other := p.user_id is distinct from who;
  if for_other then
    select left(coalesce(nullif(btrim(u.full_name), ''), u.email), 120) || ', ' || replace(g.relationship::text, '_', ' ')
    into completed
    from public.patient_guardians g join public.profiles u on u.id = g.guardian_user_id
    where g.patient_id = p.id and g.guardian_user_id = who;
  end if;
  if not p.registration_required then
    raise exception 'You do not need to complete this form.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patient_registrations r where r.patient_id = p.id) then
    raise exception 'This form is already complete.' using errcode = '22023';
  end if;
  if coalesce((_d ->> 'agreed')::boolean, false) is not true then
    raise exception 'Confirm your details and agree to continue.' using errcode = '22023';
  end if;
  if coalesce((_d ->> 'card_agreed')::boolean, false) is not true then
    raise exception 'Agree to register a payment card to continue.' using errcode = '22023';
  end if;
  if coalesce(_d ->> 'gp_sharing', '') not in ('yes', 'no', 'ask') then
    raise exception 'Answer every question marked as needed.' using errcode = '22023';
  end if;
  if coalesce(_d ->> 'news', '') not in ('yes', 'no') then
    raise exception 'Choose how you would like to hear from us.' using errcode = '22023';
  end if;
  if coalesce(_d ->> 'signature_png', '') !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' or char_length(_d ->> 'signature_png') > 400000 then
    raise exception 'Sign the form to continue.' using errcode = '22023';
  end if;
  if sex_given is null or sex_given not in ('F', 'M') then
    raise exception 'Choose your sex at birth.' using errcode = '22023';
  end if;
  if path !~ ('^' || p.id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$')
    or not exists (select 1 from storage.objects o where o.bucket_id = 'identity' and o.name = path) then
    raise exception 'Upload a copy of your photo ID.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(array['phone', 'address_line1', 'town', 'postcode', 'next_of_kin_name', 'next_of_kin_relationship', 'next_of_kin_phone', 'gp_name', 'gp_practice', 'occupation', 'main_reason', 'concern_duration', 'health_goals', 'heard_about', 'signed_name']) k
    where nullif(btrim(coalesce(_d ->> k, '')), '') is null
  ) then
    raise exception 'Answer every question marked as needed.' using errcode = '22023';
  end if;

  insert into public.patient_registrations (
    patient_id, submitted_by, version, title, address_line1, address_line2, town, postcode, country,
    next_of_kin_name, next_of_kin_relationship, next_of_kin_phone, gp_name, gp_practice, occupation,
    main_reason, concern_duration, already_tried, health_goals, identity_path, news_opt_out, whatsapp_consent, completed_by,
    preferred_name, gp_sharing, other_specialists, heard_about, referred_by, card_agreed, signature_png, signed_name, signed_on
  ) values (
    p.id, who, coalesce(nullif(btrim(_d ->> 'version'), ''), 'unversioned'),
    nullif(btrim(coalesce(_d ->> 'title', '')), ''), nullif(btrim(coalesce(_d ->> 'address_line1', '')), ''),
    nullif(btrim(coalesce(_d ->> 'address_line2', '')), ''), nullif(btrim(coalesce(_d ->> 'town', '')), ''),
    nullif(btrim(coalesce(_d ->> 'postcode', '')), ''), nullif(btrim(coalesce(_d ->> 'country', '')), ''),
    btrim(_d ->> 'next_of_kin_name'), btrim(_d ->> 'next_of_kin_relationship'), btrim(_d ->> 'next_of_kin_phone'),
    btrim(_d ->> 'gp_name'), btrim(_d ->> 'gp_practice'), btrim(_d ->> 'occupation'),
    btrim(_d ->> 'main_reason'), btrim(_d ->> 'concern_duration'), nullif(btrim(coalesce(_d ->> 'already_tried', '')), ''), btrim(_d ->> 'health_goals'),
    path, (_d ->> 'news') = 'no', true, completed,
    nullif(btrim(coalesce(_d ->> 'preferred_name', '')), ''), _d ->> 'gp_sharing', nullif(btrim(coalesce(_d ->> 'other_specialists', '')), ''),
    btrim(_d ->> 'heard_about'), nullif(btrim(coalesce(_d ->> 'referred_by', '')), ''), true, _d ->> 'signature_png', btrim(_d ->> 'signed_name'),
    (now() at time zone 'Europe/London')::date
  ) returning id into reg;

  -- What the record still lacks is filled in from the form; what is already there is never overwritten.
  update public.patient_profiles
  set sex = coalesce(sex, sex_given),
      gender_identity = coalesce(gender_identity, nullif(btrim(coalesce(_d ->> 'gender', '')), '')),
      contact_phone = coalesce(contact_phone, nullif(btrim(coalesce(_d ->> 'phone', '')), '')),
      country = coalesce(country, nullif(btrim(coalesce(_d ->> 'country', '')), '')),
      address_line1 = coalesce(address_line1, nullif(btrim(coalesce(_d ->> 'address_line1', '')), '')),
      address_line2 = coalesce(address_line2, nullif(btrim(coalesce(_d ->> 'address_line2', '')), '')),
      city = coalesce(city, nullif(btrim(coalesce(_d ->> 'town', '')), '')),
      postcode = coalesce(postcode, nullif(btrim(coalesce(_d ->> 'postcode', '')), ''))
  where id = p.id;

  -- The December 2026 form tells patients the clinic contacts them about their care by email, WhatsApp, text and
  -- telephone, as part of the terms they agree to: WhatsApp is turned on for the four kinds of care message.
  -- This rests on the care the patient asked for (UK GDPR Art 6(1)(b) and 9(2)(h)), not on consent: a choice
  -- already saved as off is left off. A guardian's own notification choices are theirs.
  if not for_other then
    insert into public.notification_preferences (user_id, topic, channel, enabled)
    select who, t.topic, 'whatsapp', true from unnest(enum_range(null::public.notification_topic)) as t(topic)
    on conflict (user_id, topic, channel) do nothing;
  end if;
  -- A patient who answered No, or Ask me each time, to sharing with their GP has letters to the GP switched off
  -- until a PA records otherwise; Yes leaves the PA to record the GP's email and switch it on.
  if _d ->> 'gp_sharing' <> 'yes' then
    update public.patient_profiles set gp_letters_consent = false where id = p.id and gp_letters_consent;
  end if;

  select u.email into email_line from public.profiles u where u.id = p.user_id;
  address_text := nullif(btrim(concat_ws(', ', nullif(btrim(coalesce(_d ->> 'address_line1', '')), ''), nullif(btrim(coalesce(_d ->> 'address_line2', '')), ''),
    nullif(btrim(coalesce(_d ->> 'town', '')), ''), nullif(btrim(coalesce(_d ->> 'postcode', '')), ''), nullif(btrim(coalesce(_d ->> 'country', '')), ''))), '');
  -- A permanent copy of the form as asked and answered; a question with no answer is left out.
  select coalesce(jsonb_agg(jsonb_build_object('question', q.question, 'answer', q.answer) order by q.ord), '[]'::jsonb) into answers
  from (values
    (0, 'Completed on their behalf by', completed),
    (1, 'Title', nullif(btrim(coalesce(_d ->> 'title', '')), '')),
    (2, 'First name', p.first_name),
    (3, 'Last name', p.last_name),
    (4, 'Preferred name', nullif(btrim(coalesce(_d ->> 'preferred_name', '')), '')),
    (5, 'Date of birth', to_char(p.date_of_birth, 'DD Mon YYYY')),
    (6, 'Email', email_line),
    (7, 'Mobile number', nullif(btrim(coalesce(_d ->> 'phone', '')), '')),
    (8, 'Address', address_text),
    (9, 'Sex at birth', case sex_given when 'F' then 'Female' else 'Male' end),
    (10, 'Gender', nullif(btrim(coalesce(_d ->> 'gender', '')), '')),
    (11, 'Occupation', btrim(_d ->> 'occupation')),
    (12, 'Next of kin, name', btrim(_d ->> 'next_of_kin_name')),
    (13, 'Next of kin, relationship', btrim(_d ->> 'next_of_kin_relationship')),
    (14, 'Next of kin, telephone', btrim(_d ->> 'next_of_kin_phone')),
    (15, 'GP name', btrim(_d ->> 'gp_name')),
    (16, 'GP practice name and address', btrim(_d ->> 'gp_practice')),
    (17, 'May we share letters and results with your GP?', case _d ->> 'gp_sharing' when 'yes' then 'Yes' when 'no' then 'No' else 'Ask me each time' end),
    (18, 'Other specialists or practitioners', nullif(btrim(coalesce(_d ->> 'other_specialists', '')), '')),
    (19, 'What is the main reason for your visit?', btrim(_d ->> 'main_reason')),
    (20, 'How long have you had this concern?', btrim(_d ->> 'concern_duration')),
    (21, 'What have you already tried (treatments, diets, supplements, practitioners)?', nullif(btrim(coalesce(_d ->> 'already_tried', '')), '')),
    (22, 'What are your top three health goals for the next 12 months?', btrim(_d ->> 'health_goals')),
    (23, 'How did you hear about us?', btrim(_d ->> 'heard_about')),
    (24, 'If you were referred, who referred you?', nullif(btrim(coalesce(_d ->> 'referred_by', '')), '')),
    (25, 'Photo ID (passport or driving licence)', 'Uploaded'),
    (26, 'I confirm and agree to all of the consent statements, the fees, payment and cancellation policy, the Privacy Notice and the Terms of Treatment and Fees', 'Agreed'),
    (27, 'I agree to register a payment card as a condition of booking, kept by the clinic''s payment provider and charged as set out in the fees, payment and cancellation policy', 'Agreed'),
    (27.5, 'How the clinic contacts patients about their care', 'By email, WhatsApp, text message, telephone and voicemail, as part of the terms agreed'),
    (28, 'Staying in touch', case when (_d ->> 'news') = 'yes' then 'Yes, keep me in touch with the doctors'' research, new innovations and news, as well as messages about my care'
      else 'Contact me only about my care' end),
    (29, 'Signed by', btrim(_d ->> 'signed_name')),
    (30, 'Signed on', to_char((now() at time zone 'Europe/London')::date, 'DD Mon YYYY'))
  ) as q(ord, question, answer)
  where q.answer is not null;
  insert into public.form_submissions (patient_id, kind, title, answers, source_id, submitted_by)
  values (p.id, 'registration', 'Registration form', answers, reg, who);
  return reg;
end;
$$;
comment on function private.submit_registration(jsonb) is 'The registration and consent form, December 2026, once per patient: completed and signed by the patient, or by a guardian who can act for them.';

-- 2. Submitted forms hold the longer questionnaire ---------------------------------------------------------

alter table public.form_submissions drop constraint form_submissions_answers_check;
alter table public.form_submissions add constraint form_submissions_answers_check check (
  jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) between 1 and 200 and pg_column_size(answers) <= 1048576
);

-- 3. The medical history questionnaire ---------------------------------------------------------------------

create table public.patient_questionnaires (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null unique references public.patient_profiles (id) on delete restrict,
  submitted_by uuid not null references public.profiles (id) on delete restrict,
  submitted_at timestamptz not null default now(),
  version text not null check (char_length(version) between 1 and 40),
  sex text not null check (sex in ('F', 'M')),
  declared_name text not null check (char_length(btrim(declared_name)) between 1 and 200),
  completed_by text check (char_length(completed_by) <= 200)
);
comment on table public.patient_questionnaires is 'That a patient completed the medical history questionnaire, once, after registration. The answers are the form_submissions row of kind questionnaire. Permanent.';
comment on column public.patient_questionnaires.sex is 'The sex at birth the questions were asked for: it decides whether the women''s or the men''s section was shown.';
create index patient_questionnaires_submitted_by_idx on public.patient_questionnaires (submitted_by);

create trigger patient_questionnaires_write_audit_log after insert or update or delete on public.patient_questionnaires
  for each row execute function private.write_audit_log();
create trigger patient_questionnaires_permanent before update or delete on public.patient_questionnaires
  for each row execute function private.reject_permanent_change();
create trigger patient_questionnaires_no_truncate before truncate on public.patient_questionnaires
  for each statement execute function private.reject_permanent_change();

alter table public.patient_questionnaires enable row level security;
alter table public.patient_questionnaires force row level security;
revoke all on table public.patient_questionnaires from public, anon, authenticated, service_role;
grant select on public.patient_questionnaires to authenticated;
create policy "Patients, guardians and staff in scope read questionnaires" on public.patient_questionnaires
  for select to authenticated
  using (patient_id in (select private.my_patient_ids()) or private.in_scope(patient_id));
-- No write policy: submit_questionnaire (as the table owner) is the only writer.

-- What the questionnaire needs to know: who it is for, their sex at birth, and whether it is still to do.
-- It is asked once registration is complete.
create function private.my_questionnaire(_patient uuid default null)
returns table (patient_id uuid, needed boolean, first_name text, last_name text, date_of_birth date, sex text, may_complete boolean, is_own boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
    exists (select 1 from public.patient_registrations r where r.patient_id = p.id)
      and not exists (select 1 from public.patient_questionnaires q where q.patient_id = p.id),
    p.first_name, p.last_name, p.date_of_birth, p.sex,
    private.may_complete_registration(p.id), private.is_own_patient(p.id)
  from public.patient_profiles p
  where p.archived_at is null
    and case when _patient is null then p.user_id = (select auth.uid()) else p.id = _patient and private.can_act_for(p.id) end;
$$;
create function public.my_questionnaire(_patient uuid default null)
returns table (patient_id uuid, needed boolean, first_name text, last_name text, date_of_birth date, sex text, may_complete boolean, is_own boolean)
language sql stable security invoker set search_path = '' as $$ select * from private.my_questionnaire(_patient); $$;

-- The questionnaire, once per patient, after registration: by the patient, or a guardian who can act for them.
-- The questions and answers arrive already written out by the server, checked against the clinic's form; here
-- only their shape and size are checked again.
create function private.submit_questionnaire(_d jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.patient_profiles;
  q uuid;
  who uuid := (select auth.uid());
  target uuid := private.try_uuid(_d ->> 'patient_id');
  for_other boolean;
  completed text;
  answers jsonb := _d -> 'answers';
  declared text := nullif(btrim(coalesce(_d ->> 'declared_name', '')), '');
begin
  if target is null then
    select * into p from public.patient_profiles where user_id = who and archived_at is null for update;
  else
    select * into p from public.patient_profiles where id = target and archived_at is null and private.may_complete_registration(id) for update;
  end if;
  if p.id is null then
    raise exception 'Only a patient, or a guardian who can act for them, can complete this form.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.patient_registrations r where r.patient_id = p.id) then
    raise exception 'Complete the registration form first.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patient_questionnaires x where x.patient_id = p.id) then
    raise exception 'This form is already complete.' using errcode = '22023';
  end if;
  if coalesce((_d ->> 'declared')::boolean, false) is not true or declared is null or char_length(declared) > 200 then
    raise exception 'Confirm the declaration and type your full name.' using errcode = '22023';
  end if;
  if coalesce(_d ->> 'sex', '') not in ('F', 'M') or (p.sex is not null and p.sex <> _d ->> 'sex') then
    raise exception 'Choose your sex at birth.' using errcode = '22023';
  end if;
  if jsonb_typeof(answers) is distinct from 'array' or jsonb_array_length(answers) not between 1 and 200 or exists (
    select 1 from jsonb_array_elements(answers) e
    where jsonb_typeof(e -> 'question') is distinct from 'string' or jsonb_typeof(e -> 'answer') is distinct from 'string'
      or char_length(e ->> 'question') not between 1 and 400 or char_length(e ->> 'answer') not between 1 and 4000
  ) then
    raise exception 'Answer every question marked as needed.' using errcode = '22023';
  end if;
  for_other := p.user_id is distinct from who;
  if for_other then
    select left(coalesce(nullif(btrim(u.full_name), ''), u.email), 120) || ', ' || replace(g.relationship::text, '_', ' ')
    into completed
    from public.patient_guardians g join public.profiles u on u.id = g.guardian_user_id
    where g.patient_id = p.id and g.guardian_user_id = who;
  end if;

  insert into public.patient_questionnaires (patient_id, submitted_by, version, sex, declared_name, completed_by)
  values (p.id, who, coalesce(nullif(btrim(_d ->> 'version'), ''), 'unversioned'), _d ->> 'sex', declared, completed)
  returning id into q;
  -- Sex at birth on the record is filled in only when it is empty, as registration does.
  update public.patient_profiles set sex = coalesce(sex, _d ->> 'sex') where id = p.id;
  insert into public.form_submissions (patient_id, kind, title, answers, source_id, submitted_by)
  values (p.id, 'questionnaire', 'Medical history questionnaire', answers, q, who);
  return q;
end;
$$;
comment on function private.submit_questionnaire(jsonb) is 'The medical history questionnaire, once per patient after registration: by the patient, or a guardian who can act for them.';
create function public.submit_questionnaire(_d jsonb)
returns uuid language sql security invoker set search_path = '' as $$ select private.submit_questionnaire(_d); $$;

revoke all on function private.my_questionnaire(uuid), public.my_questionnaire(uuid), private.submit_questionnaire(jsonb), public.submit_questionnaire(jsonb) from public, anon, authenticated;
grant execute on function private.my_questionnaire(uuid), public.my_questionnaire(uuid), private.submit_questionnaire(jsonb), public.submit_questionnaire(jsonb) to authenticated;
