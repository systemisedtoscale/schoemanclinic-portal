-- Contacts, sending documents to them, and payment requests (Dr Schoeman, 15 December 2026).
--
-- 1. Contacts: the clinic's professional address book (pharmacies, specialists, other doctors, GP
--    practices, labs). Kept in GoHighLevel, tagged there, and copied here each night; one added here is
--    added to GoHighLevel too. Never a patient: patients are on their own records.
-- 2. Sending to a contact: a signed letter or a document goes from a patient's record only to a
--    contact in the address book (never an address typed in), so nothing reaches the wrong person.
--    Each sending is kept, with who sent it and where it went.
-- 3. Payment requests: a product from the clinic's Stripe catalogue, sent to the patient as a Stripe
--    payment page and marked paid when Stripe says so. Stripe holds the prices; Clinic Hub keeps who
--    was asked to pay for what, and when they paid.

-- 1. Contacts -------------------------------------------------------------------------------------------

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('pharmacy', 'specialist', 'doctor', 'gp', 'lab', 'other')),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  organisation text check (char_length(organisation) <= 160),
  email text check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  phone text check (char_length(phone) <= 40),
  address text check (char_length(address) <= 500),
  notes text check (char_length(notes) <= 2000),
  ghl_contact_id text unique check (ghl_contact_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  created_by uuid references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.contacts is 'The clinic''s professional contacts (pharmacies, specialists, doctors, GP practices, labs), copied from GoHighLevel by tag or added here. Never patients. Archived, never deleted.';
comment on column public.contacts.ghl_contact_id is 'The GoHighLevel contact this is, when it came from there or was sent there.';
create index contacts_kind_idx on public.contacts (kind) where archived_at is null;
create index contacts_created_by_idx on public.contacts (created_by);

create trigger contacts_set_updated_at before update on public.contacts
  for each row execute function private.set_updated_at();
create trigger contacts_write_audit_log after insert or update or delete on public.contacts
  for each row execute function private.write_audit_log();

alter table public.contacts enable row level security;
alter table public.contacts force row level security;
revoke all on public.contacts from public, anon, authenticated;
grant select on public.contacts to authenticated;
grant insert (kind, name, organisation, email, phone, address, notes, created_by) on public.contacts to authenticated;
grant update (kind, name, organisation, email, phone, address, notes, archived_at) on public.contacts to authenticated;

create policy "Doctors, nurses, PAs and admins read contacts" on public.contacts
  for select to authenticated
  using ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('pa')) or (select private.has_role('admin')));
create policy "Doctors, PAs and admins add contacts, as themselves" on public.contacts
  for insert to authenticated
  with check (((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) and created_by = (select private.my_staff_id()));
create policy "Doctors, PAs and admins change contacts" on public.contacts
  for update to authenticated
  using ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
  with check ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')));

-- The nightly copy from GoHighLevel, by the service role: matched on the GoHighLevel id; a contact
-- archived here stays archived.
create function private.save_ghl_contact(_ghl_id text, _kind text, _name text, _organisation text, _email text, _phone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A patient's GoHighLevel contact is never copied into the address book, whatever its tags.
  if exists (select 1 from public.patient_profiles p where p.ghl_contact_id = _ghl_id) then
    return;
  end if;
  perform set_config('app.system_actor', 'ghl-contacts', true);
  insert into public.contacts (ghl_contact_id, kind, name, organisation, email, phone)
  values (_ghl_id, _kind, left(btrim(_name), 160), nullif(left(btrim(coalesce(_organisation, '')), 160), ''),
          nullif(lower(btrim(coalesce(_email, ''))), ''), nullif(left(btrim(coalesce(_phone, '')), 40), ''))
  on conflict (ghl_contact_id) do update
    -- An email already held is kept: where documents go never changes from GoHighLevel without a
    -- person here changing it (S-483).
    set kind = excluded.kind, name = excluded.name, organisation = excluded.organisation,
        email = coalesce(public.contacts.email, excluded.email), phone = excluded.phone
    where (public.contacts.kind, public.contacts.name, public.contacts.organisation, public.contacts.email, public.contacts.phone)
          is distinct from (excluded.kind, excluded.name, excluded.organisation, coalesce(public.contacts.email, excluded.email), excluded.phone);
  perform set_config('app.system_actor', '', true);
end;
$$;
revoke all on function private.save_ghl_contact(text, text, text, text, text, text) from public, anon, authenticated;

create function public.save_ghl_contact(_ghl_id text, _kind text, _name text, _organisation text, _email text, _phone text)
returns void language sql security invoker set search_path = ''
as $$ select private.save_ghl_contact(_ghl_id, _kind, _name, _organisation, _email, _phone); $$;
revoke all on function public.save_ghl_contact(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_ghl_contact(text, text, text, text, text, text), private.save_ghl_contact(text, text, text, text, text, text) to service_role;

-- A contact added in Clinic Hub and then sent to GoHighLevel: the id GoHighLevel gave it. Service role.
create function private.set_contact_ghl_id(_contact uuid, _ghl_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'ghl-contacts', true);
  update public.contacts set ghl_contact_id = _ghl_id where id = _contact and ghl_contact_id is null;
  perform set_config('app.system_actor', '', true);
end;
$$;
revoke all on function private.set_contact_ghl_id(uuid, text) from public, anon, authenticated;
create function public.set_contact_ghl_id(_contact uuid, _ghl_id text)
returns void language sql security invoker set search_path = ''
as $$ select private.set_contact_ghl_id(_contact, _ghl_id); $$;
revoke all on function public.set_contact_ghl_id(uuid, text) from public, anon, authenticated;
grant execute on function public.set_contact_ghl_id(uuid, text), private.set_contact_ghl_id(uuid, text) to service_role;

-- 2. Sending a letter or document to a contact ---------------------------------------------------

create table public.contact_sends (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  contact_id uuid not null references public.contacts (id) on delete restrict,
  letter_id uuid references public.letters (id) on delete restrict,
  document_id uuid references public.documents (id) on delete restrict,
  recipient_name text not null,
  recipient_email text not null,
  sent_by uuid not null references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  failed_at timestamptz,
  constraint contact_sends_one_item check ((letter_id is null) <> (document_id is null)),
  constraint contact_sends_one_end check (sent_at is null or failed_at is null)
);
comment on table public.contact_sends is 'A signed letter or a document emailed from a patient''s record to a contact in the address book: what, to whom, by whom, when, and whether it went. Never deleted.';
create index contact_sends_patient_idx on public.contact_sends (patient_id, created_at desc);
create index contact_sends_contact_idx on public.contact_sends (contact_id);
create index contact_sends_letter_idx on public.contact_sends (letter_id);
create index contact_sends_document_idx on public.contact_sends (document_id);
create index contact_sends_sent_by_idx on public.contact_sends (sent_by);
create trigger contact_sends_write_audit_log after insert or update or delete on public.contact_sends
  for each row execute function private.write_audit_log();

alter table public.contact_sends enable row level security;
alter table public.contact_sends force row level security;
revoke all on public.contact_sends from public, anon, authenticated;
grant select on public.contact_sends to authenticated;
create policy "Staff who can open the record read what was sent from it" on public.contact_sends
  for select to authenticated
  using (private.in_scope(patient_id));

-- Starting a sending: checks the person, the patient, the item and the contact, keeps the address as
-- it is now, and returns where to send it. Lab reports are never sent this way: results go out as
-- the results PDF once released.
create function private.start_contact_send(_contact uuid, _letter uuid, _document uuid)
returns table (send_id uuid, recipient_email text, recipient_name text, storage_path text, patient_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff uuid := private.my_staff_id();
  c public.contacts;
  pid uuid;
  path text := null;
  new_id uuid;
begin
  if staff is null or not ((select private.has_role('doctor')) or (select private.has_role('pa'))) then
    raise exception 'Only doctors and PAs send documents to a contact.' using errcode = '42501';
  end if;
  if (_letter is null) = (_document is null) then
    raise exception 'Send a letter or a document.' using errcode = '22023';
  end if;
  if _letter is not null then
    select l.patient_id into pid from public.letters l where l.id = _letter and l.status = 'signed' and l.archived_at is null;
    if not found then raise exception 'Only a signed letter can be sent.' using errcode = '22023'; end if;
  else
    select d.patient_id, d.storage_path into pid, path from public.documents d
    where d.id = _document and d.archived_at is null and d.patient_id is not null and d.kind <> 'lab_report'
      -- A lab file filed under another kind is still a lab file (S-481).
      and not exists (select 1 from public.lab_reports r where r.document_id = d.id)
      and not exists (select 1 from public.result_imports i where i.document_id = d.id);
    if not found then raise exception 'That document cannot be sent. Lab results go out as the results PDF once released.' using errcode = '22023'; end if;
  end if;
  if not private.in_scope(pid) then
    raise exception 'You cannot send from this record.' using errcode = '42501';
  end if;
  select * into c from public.contacts where id = _contact and archived_at is null;
  if not found then raise exception 'Choose a contact from the address book.' using errcode = '22023'; end if;
  if c.email is null then raise exception 'That contact has no email address. Add one under Contacts.' using errcode = '22023'; end if;

  insert into public.contact_sends (patient_id, contact_id, letter_id, document_id, recipient_name, recipient_email, sent_by)
  values (pid, c.id, _letter, _document, coalesce(c.organisation, c.name), c.email, staff)
  returning id into new_id;
  return query select new_id, c.email, coalesce(nullif(c.name, ''), c.organisation), path, pid;
end;
$$;
revoke all on function private.start_contact_send(uuid, uuid, uuid) from public, anon;
grant execute on function private.start_contact_send(uuid, uuid, uuid) to authenticated;
create function public.start_contact_send(_contact uuid, _letter uuid, _document uuid)
returns table (send_id uuid, recipient_email text, recipient_name text, storage_path text, patient_id uuid)
language sql security invoker set search_path = ''
as $$ select * from private.start_contact_send(_contact, _letter, _document); $$;
revoke all on function public.start_contact_send(uuid, uuid, uuid) from public, anon;
grant execute on function public.start_contact_send(uuid, uuid, uuid) to authenticated;

create function private.finish_contact_send(_send uuid, _sent boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'contact-send', true);
  update public.contact_sends
  set sent_at = case when _sent then now() end, failed_at = case when _sent then null else now() end
  where id = _send and sent_at is null and failed_at is null;
  if not found then
    perform set_config('app.system_actor', '', true);
    raise exception 'That sending is already finished.' using errcode = '23505';
  end if;
  perform set_config('app.system_actor', '', true);
end;
$$;
-- Finished by the server once the email service has answered, never by the sender (S-487).
revoke all on function private.finish_contact_send(uuid, boolean) from public, anon, authenticated;
grant execute on function private.finish_contact_send(uuid, boolean) to service_role;
create function public.finish_contact_send(_send uuid, _sent boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.finish_contact_send(_send, _sent); $$;
revoke all on function public.finish_contact_send(uuid, boolean) from public, anon, authenticated;
grant execute on function public.finish_contact_send(uuid, boolean) to service_role;

-- 3. Payment requests ------------------------------------------------------------------------------

create table public.patient_charges (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  appointment_id uuid references public.appointments (id) on delete restrict,
  stripe_price_id text not null check (stripe_price_id ~ '^price_[A-Za-z0-9]{1,200}$'),
  description text not null check (char_length(btrim(description)) between 1 and 200),
  amount_pence integer not null check (amount_pence between 50 and 5000000),
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'cancelled')),
  checkout_session_id text unique check (checkout_session_id ~ '^cs_[A-Za-z0-9_]{1,250}$'),
  checkout_url text check (checkout_url like 'https://checkout.stripe.com/%' and char_length(checkout_url) <= 1000),
  expires_at timestamptz,
  payment_intent text check (char_length(payment_intent) <= 255),
  created_by uuid not null references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  constraint patient_charges_paid_has_time check ((status = 'paid') = (paid_at is not null))
);
comment on table public.patient_charges is 'A payment a patient was asked to make for a product in the clinic''s Stripe catalogue: what, how much, the Stripe payment page, and whether it was paid. Written by its functions only.';
create index patient_charges_patient_idx on public.patient_charges (patient_id, created_at desc);
create index patient_charges_appointment_idx on public.patient_charges (appointment_id);
create index patient_charges_created_by_idx on public.patient_charges (created_by);
create index patient_charges_status_idx on public.patient_charges (status) where status = 'sent';
create trigger patient_charges_write_audit_log after insert or update or delete on public.patient_charges
  for each row execute function private.write_audit_log();

alter table public.patient_charges enable row level security;
alter table public.patient_charges force row level security;
revoke all on public.patient_charges from public, anon, authenticated;
grant select on public.patient_charges to authenticated;
create policy "Doctors, PAs and admins who can open the record read its payment requests" on public.patient_charges
  for select to authenticated
  using (((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) and private.in_scope(patient_id));

-- A draft request, before Stripe is asked for a page. The price and description come from Stripe,
-- read by the server; the database checks who asks and for whom.
create function private.create_patient_charge(_patient uuid, _appointment uuid, _price text, _description text, _amount integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff uuid := private.my_staff_id();
  new_id uuid;
begin
  if staff is null or not ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'Only doctors, PAs and admins ask for payments.' using errcode = '42501';
  end if;
  if not private.in_scope(_patient) or not exists (select 1 from public.patient_profiles where id = _patient and archived_at is null) then
    raise exception 'You cannot ask this patient to pay.' using errcode = '42501';
  end if;
  if _appointment is not null and not exists (select 1 from public.appointments a where a.id = _appointment and a.patient_id = _patient) then
    raise exception 'That appointment belongs to another patient.' using errcode = '22023';
  end if;
  insert into public.patient_charges (patient_id, appointment_id, stripe_price_id, description, amount_pence, created_by)
  values (_patient, _appointment, _price, btrim(_description), _amount, staff)
  returning id into new_id;
  return new_id;
end;
$$;

-- The Stripe page for a draft, recorded by the server right after Stripe made it: never by a person,
-- so no other page can be put on a request (S-485).
create function private.attach_charge_checkout(_charge uuid, _session text, _url text, _expires timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'stripe-checkout', true);
  update public.patient_charges
  set checkout_session_id = _session, checkout_url = _url, expires_at = _expires, status = 'sent', sent_at = now()
  where id = _charge and status = 'draft';
  if not found then
    perform set_config('app.system_actor', '', true);
    raise exception 'That payment request has already been sent.' using errcode = '23505';
  end if;
  perform set_config('app.system_actor', '', true);
end;
$$;

-- Cancelling one not yet paid (the Stripe page is expired by the server first).
create function private.cancel_patient_charge(_charge uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pid uuid;
begin
  if private.my_staff_id() is null or not ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'Only doctors, PAs and admins cancel payment requests.' using errcode = '42501';
  end if;
  select patient_id into pid from public.patient_charges where id = _charge;
  if not found or not private.in_scope(pid) then
    raise exception 'You cannot cancel this payment request.' using errcode = '42501';
  end if;
  update public.patient_charges set status = 'cancelled', cancelled_at = now()
  where id = _charge and status in ('draft', 'sent');
  if not found then raise exception 'Only a payment request not yet paid can be cancelled.' using errcode = '22023'; end if;
end;
$$;

-- Stripe says a request was paid. Service role, from the webhook. True when newly paid; refuses a
-- wrong amount. A cancelled request that is paid anyway is marked paid (the money arrived), and the
-- webhook tells the team to check it.
create function private.mark_patient_charge_paid(_charge uuid, _session text, _payment_intent text, _amount integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.patient_charges;
begin
  perform set_config('app.system_actor', 'stripe-webhook', true);
  select * into c from public.patient_charges where id = _charge for update;
  if not found or c.checkout_session_id is distinct from _session then
    perform set_config('app.system_actor', '', true);
    return false;
  end if;
  if c.amount_pence <> _amount then
    perform set_config('app.system_actor', '', true);
    raise exception 'The amount paid does not match the request.' using errcode = '22023';
  end if;
  if c.status = 'paid' then
    perform set_config('app.system_actor', '', true);
    return false;
  end if;
  update public.patient_charges set status = 'paid', paid_at = now(), payment_intent = nullif(_payment_intent, '') where id = _charge;
  perform set_config('app.system_actor', '', true);
  return true;
end;
$$;

revoke all on function
  private.create_patient_charge(uuid, uuid, text, text, integer),
  private.attach_charge_checkout(uuid, text, text, timestamptz),
  private.cancel_patient_charge(uuid),
  private.mark_patient_charge_paid(uuid, text, text, integer)
from public, anon, authenticated;

create function public.create_patient_charge(_patient uuid, _appointment uuid, _price text, _description text, _amount integer)
returns uuid language sql security invoker set search_path = ''
as $$ select private.create_patient_charge(_patient, _appointment, _price, _description, _amount); $$;
create function public.attach_charge_checkout(_charge uuid, _session text, _url text, _expires timestamptz)
returns void language sql security invoker set search_path = ''
as $$ select private.attach_charge_checkout(_charge, _session, _url, _expires); $$;
create function public.cancel_patient_charge(_charge uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.cancel_patient_charge(_charge); $$;
create function public.mark_patient_charge_paid(_charge uuid, _session text, _payment_intent text, _amount integer)
returns boolean language sql security invoker set search_path = ''
as $$ select private.mark_patient_charge_paid(_charge, _session, _payment_intent, _amount); $$;

revoke all on function
  public.create_patient_charge(uuid, uuid, text, text, integer),
  public.attach_charge_checkout(uuid, text, text, timestamptz),
  public.cancel_patient_charge(uuid),
  public.mark_patient_charge_paid(uuid, text, text, integer)
from public, anon, authenticated;

grant execute on function
  private.create_patient_charge(uuid, uuid, text, text, integer),
  private.cancel_patient_charge(uuid),
  public.create_patient_charge(uuid, uuid, text, text, integer),
  public.cancel_patient_charge(uuid)
to authenticated;
grant execute on function private.attach_charge_checkout(uuid, text, text, timestamptz), public.attach_charge_checkout(uuid, text, text, timestamptz) to service_role;
grant execute on function private.mark_patient_charge_paid(uuid, text, text, integer), public.mark_patient_charge_paid(uuid, text, text, integer) to service_role;
