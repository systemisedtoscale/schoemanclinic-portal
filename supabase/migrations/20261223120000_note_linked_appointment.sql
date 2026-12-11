-- A draft note can be linked to one of the patient's appointments, as in Dr Schoeman's prototype
-- (11 December 2026). New notes could already carry an appointment; a draft can now change it.
-- The appointment must belong to the same patient, and a signed note stays final (the existing
-- lock refuses any change to it, this column included).

create or replace function private.clinical_note_appointment_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.appointment_id is not null and not exists (
    select 1 from public.appointments a where a.id = new.appointment_id and a.patient_id = new.patient_id
  ) then
    raise exception 'That appointment belongs to another patient.' using errcode = '22023';
  end if;
  return new;
end;
$$;
comment on function private.clinical_note_appointment_check() is 'Trigger: a note''s linked appointment must belong to the note''s patient.';
revoke all on function private.clinical_note_appointment_check() from public, anon, authenticated;

create trigger clinical_notes_appointment_check
  before update of appointment_id on public.clinical_notes
  for each row execute function private.clinical_note_appointment_check();

grant update (appointment_id) on public.clinical_notes to authenticated;
