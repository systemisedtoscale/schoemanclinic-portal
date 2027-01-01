-- A consultant's speciality in the address book (Dr Schoeman, 1 January 2027).
--
--   The clinic's list of consultants is public.contacts: specialists and doctors, with their hospital or
--   clinic, address, email and phone. Only the speciality was missing. Who reads, adds, changes and
--   archives contacts is unchanged. The nightly copy from GoHighLevel does not touch it.

alter table public.contacts
  add column speciality text check (char_length(btrim(speciality)) between 1 and 120);
comment on column public.contacts.speciality is 'What a specialist or doctor practises, such as cardiology. Printed under their name on a referral letter.';
grant insert (speciality) on public.contacts to authenticated;
grant update (speciality) on public.contacts to authenticated;
