-- Referral letters to a consultant (Dr Schoeman, 1 January 2027).
--
--   A referral is a letter like any other: written by a doctor, from a note of the same patient, and
--   final once its author signs it. It differs in who it is for. The doctor chooses a specialist or
--   doctor from the address book, and signing copies that person's details, and the patient's, into the
--   letter. Supplements with shop links and discount codes are never part of it.
--   No new way to send: a doctor or PA sends a signed letter to a contact as before.

alter table public.letters
  add column kind text not null default 'consultation' check (kind in ('consultation', 'referral')),
  add column contact_id uuid references public.contacts (id) on delete restrict,
  add column patient_details text,
  add constraint letters_contact_on_referral_only check (kind = 'referral' or contact_id is null),
  add constraint letters_referral_has_no_supplement_links check (kind <> 'referral' or cardinality(supplement_ids) = 0),
  add constraint letters_signed_referral_is_addressed check (
    kind <> 'referral' or status <> 'signed' or (contact_id is not null and patient_details is not null)
  );
comment on table public.letters is 'Letters to patients, and referral letters about them to a consultant. Final once signed: nobody edits a signed letter. Patients do not read this table.';
comment on column public.letters.kind is 'consultation: to the patient. referral: to a consultant, about the patient. Set when the letter is started.';
comment on column public.letters.contact_id is 'The consultant a referral letter is for, from the address book.';
comment on column public.letters.patient_details is 'On a signed referral letter, who it is about: name, date of birth and address as they were at signing.';
comment on column public.letters.recipient_name is 'Who the letter is addressed to, as they were when it was signed: the patient, or the consultant on a referral.';
create index letters_contact_id_idx on public.letters (contact_id);

-- The existing policies cover both: a doctor starts a letter, and only its author changes the draft.
-- patient_details is not granted, and kind only when starting.
grant insert (kind) on public.letters to authenticated;
grant update (contact_id) on public.letters to authenticated;

create function private.letter_recipient_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.kind <> old.kind then
    raise exception 'A letter cannot change from one kind to another.' using errcode = '42501';
  end if;
  if new.contact_id is not null and not exists (
    select 1 from public.contacts c
    where c.id = new.contact_id and c.archived_at is null and c.kind in ('specialist', 'doctor')
  ) then
    raise exception 'Choose a specialist or doctor who is in Contacts.' using errcode = '22023';
  end if;
  return new;
end;
$$;
comment on function private.letter_recipient_check() is 'Trigger: a referral letter goes only to a current specialist or doctor in the address book, and a letter keeps its kind.';
-- Runs after letters_lock (triggers run in name order), so a signed letter is refused first.
create trigger letters_recipient_check before insert or update of kind, contact_id on public.letters
  for each row execute function private.letter_recipient_check();
revoke all on function private.letter_recipient_check() from public, anon, authenticated;

-- Signing, as before for a consultation letter. A referral also needs its consultant, still in the
-- address book, and no mark left by drafting; it takes the consultant's and the patient's details.
-- Any letter's supplement links must still be what the clinic's list says.
create or replace function private.sign_letter(_letter uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff uuid := private.my_staff_id();
  l public.letters;
  c public.contacts;
  parts text[];
begin
  select * into l from public.letters where id = _letter for update;
  if not found or staff is null or l.author_id <> staff or not private.in_scope(l.patient_id)
    or not private.has_role('doctor') then
    raise exception 'You cannot sign this letter.' using errcode = '42501';
  end if;
  if l.status = 'signed' then
    raise exception 'This letter is already signed.' using errcode = '23505';
  end if;
  if l.archived_at is not null then
    raise exception 'This draft was archived.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.staff_profiles s where s.id = staff and btrim(coalesce(s.gmc_number, '')) <> ''
  ) then
    raise exception 'Your GMC number is missing. Ask an admin to add it under Team and settings, then sign.' using errcode = '22023';
  end if;
  -- Only a part that is printed counts: the keys of lib/letters/sections.ts for this kind, as text.
  parts := case l.kind
    when 'referral' then array['summary', 'concerns', 'medical_history', 'medications', 'allergies', 'examination',
      'blood_results', 'test_results', 'treatment_plan', 'request']
    else array['summary', 'concerns', 'blood_results', 'explanations', 'test_results', 'treatment_plan',
      'supplements', 'repeat_prescriptions', 'lifestyle', 'next_steps', 'follow_up']
  end;
  if not exists (
    select 1 from jsonb_each(l.content) part
    where part.key = any (parts)
      and jsonb_typeof(part.value) = 'string' and btrim(part.value #>> '{}', E' \t\r\n') <> ''
  ) then
    raise exception 'Write the letter before signing it.' using errcode = '22023';
  end if;
  -- Held until the letter is signed, so the list cannot change in between.
  perform 1 from public.supplements s where s.id = any (l.supplement_ids) for share;
  if l.supplement_links <> private.current_supplement_links(l.supplement_ids) then
    raise exception 'A supplement in this letter has changed or is no longer on the list. Save the letter, check its supplements, then sign.' using errcode = '22023';
  end if;
  if l.kind = 'referral' then
    select * into c from public.contacts x
    where x.id = l.contact_id and x.archived_at is null and x.kind in ('specialist', 'doctor')
    for share;
    if not found then
      raise exception 'Choose the consultant this letter is for, then sign.' using errcode = '22023';
    end if;
    -- The marks lib/letters/ai-draft.ts and lib/letters/redact.ts leave for the doctor.
    if l.content::text ~* '\[(check|first name|surname|date of birth|clinic reference|address|postcode|email|phone)\]' then
      raise exception 'The letter still has a mark in square brackets, such as [check]. Complete or remove it, then sign.' using errcode = '22023';
    end if;
  end if;
  update public.letters x
  set status = 'signed',
    signed_at = now(),
    signed_by = staff,
    recipient_name = case l.kind when 'referral' then c.name else p.first_name || ' ' || p.last_name end,
    recipient_address = case l.kind
      when 'referral' then nullif(concat_ws(E'\n', nullif(btrim(c.speciality), ''),
        case when btrim(c.organisation) <> btrim(c.name) then nullif(btrim(c.organisation), '') end,
        nullif(btrim(c.address), '')), '')
      else nullif(concat_ws(E'\n', nullif(btrim(p.address_line1), ''), nullif(btrim(p.address_line2), ''),
        nullif(btrim(p.city), ''), nullif(btrim(p.postcode), ''), nullif(btrim(p.country), '')), '')
    end,
    patient_details = case l.kind when 'referral' then concat_ws(E'\n',
      p.first_name || ' ' || p.last_name,
      'Date of birth: ' || to_char(p.date_of_birth, 'FMDD FMMonth YYYY'),
      nullif(concat_ws(', ', nullif(btrim(p.address_line1), ''), nullif(btrim(p.address_line2), ''),
        nullif(btrim(p.city), ''), nullif(btrim(p.postcode), ''), nullif(btrim(p.country), '')), '')) end,
    signer_name = u.full_name,
    signer_job_title = s.job_title,
    signer_gmc_number = s.gmc_number
  from public.patient_profiles p, public.staff_profiles s
  join public.profiles u on u.id = s.user_id
  where x.id = _letter and p.id = x.patient_id and s.id = staff;
end;
$$;
comment on function private.sign_letter(uuid) is 'Signs a draft letter. Its author, who must be a doctor with a GMC number; a referral also needs its consultant. After this the letter is locked.';

-- A signed consultation letter ticks the Letter step. A signed referral only shows the Referral step as
-- in progress: it is not finished until somebody has sent it, and a person marks that.
create or replace function private.letter_signed_follow_up()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'signed' and old.status = 'draft' and new.appointment_id is not null
    and exists (select 1 from public.appointments a where a.id = new.appointment_id and a.status <> 'cancelled') then
    if new.kind = 'referral' then
      insert into public.appointment_actions (appointment_id, patient_id, kind, status, note, updated_by)
      values (new.appointment_id, new.patient_id, 'referral', 'in_progress', '', new.signed_by)
      on conflict (appointment_id, kind) do update
        set status = 'in_progress', updated_by = excluded.updated_by;
    else
      insert into public.appointment_actions (appointment_id, patient_id, kind, status, note, updated_by)
      values (new.appointment_id, new.patient_id, 'letter', 'done', '', new.signed_by)
      on conflict (appointment_id, kind) do update
        set status = 'done', updated_by = excluded.updated_by;
    end if;
  end if;
  return null;
end;
$$;
comment on function private.letter_signed_follow_up() is 'Trigger: a signed consultation letter ticks its appointment''s Letter step; a signed referral marks Referral in progress until it is sent.';
