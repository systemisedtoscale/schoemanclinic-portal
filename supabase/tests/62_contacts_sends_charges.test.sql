-- Contacts, sending to them, and payment requests: who may do what, and the money rules.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

-- Structure
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.contacts'::regclass), 'contacts: RLS forced');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.contact_sends'::regclass), 'contact sends: RLS forced');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.patient_charges'::regclass), 'payment requests: RLS forced');
select ok(not has_table_privilege('authenticated', 'public.contacts', 'DELETE'), 'contacts are archived, never deleted');
select ok(not has_table_privilege('authenticated', 'public.patient_charges', 'INSERT'), 'payment requests are made by their function only');
select ok(not has_table_privilege('authenticated', 'public.patient_charges', 'UPDATE'), 'and changed by their functions only');
select ok(not has_table_privilege('authenticated', 'public.contact_sends', 'INSERT'), 'sendings are kept by their function only');
select ok(not has_function_privilege('authenticated', 'public.mark_patient_charge_paid(uuid, text, text, integer)', 'EXECUTE'), 'only Stripe''s webhook marks a payment paid');
select ok(not has_function_privilege('authenticated', 'public.save_ghl_contact(text, text, text, text, text, text)', 'EXECUTE'), 'only the server copies contacts from GoHighLevel');
select ok(not has_function_privilege('anon', 'public.start_contact_send(uuid, uuid, uuid)', 'EXECUTE'), 'anon cannot send');
select ok(not has_function_privilege('authenticated', 'public.finish_contact_send(uuid, boolean)', 'EXECUTE'), 'only the server records whether a sending went');
select ok(not has_function_privilege('authenticated', 'public.attach_charge_checkout(uuid, text, text, timestamptz)', 'EXECUTE'), 'only the server puts a Stripe page on a request');

-- The nightly copy, as the server: a professional is saved, a patient's GoHighLevel contact never is.
set local role service_role;
select lives_ok($$ select public.save_ghl_contact('ghl_test_pharmacy', 'pharmacy', 'Test Pharmacy', '', 'pharmacy@example.test', '') $$, 'the server copies a tagged contact');
select lives_ok($$ select public.save_ghl_contact('ghl_contact_demo_eh', 'doctor', 'Eleanor Hart', '', 'eleanor.hart@example.test', '') $$, 'and is not stopped by a patient''s contact');
select lives_ok($$ select public.save_ghl_contact('ghl_test_pharmacy', 'pharmacy', 'Test Pharmacy', '', 'changed@example.test', '') $$, 'a second copy runs');
reset role;
select is((select count(*)::int from public.contacts where ghl_contact_id = 'ghl_contact_demo_eh'), 0, 'a patient never enters the address book');
select is((select email from public.contacts where ghl_contact_id = 'ghl_test_pharmacy'), 'pharmacy@example.test', 'an email already held is not changed by GoHighLevel');

-- Contacts: a doctor adds one as herself; a patient can neither add nor read them.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.contacts (kind, name, email, created_by) values ('specialist', 'Dr Test Specialist', 'specialist@example.test', 'b0000000-0000-4000-8000-000000000001') $$, 'a doctor adds a contact');
select throws_ok($$ insert into public.contacts (kind, name, created_by) values ('pharmacy', 'Not me', 'b0000000-0000-4000-8000-000000000002') $$, '42501', null, 'but not in another''s name');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000005');
select throws_ok($$ insert into public.contacts (kind, name, created_by) values ('pharmacy', 'Coach', 'b0000000-0000-4000-8000-000000000005') $$, '42501', null, 'a health coach cannot add a contact');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.contacts), 0, 'a patient sees no contacts');
select throws_ok($$ insert into public.contacts (kind, name, created_by) values ('pharmacy', 'X', null) $$, '42501', null, 'and cannot add one');
reset role;

-- Sending: only a signed letter or a document that is not a lab report, to a listed contact with an email.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select * from public.start_contact_send((select id from public.contacts where name = 'Dr Test Specialist'), null, null) $$, '22023', null, 'something must be sent');
select throws_ok($$ select * from public.start_contact_send(gen_random_uuid(), gen_random_uuid(), null) $$, '22023', null, 'an unknown letter is refused');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select * from public.start_contact_send(gen_random_uuid(), gen_random_uuid(), null) $$, '42501', null, 'a patient cannot send');
reset role;

-- Payment requests: a doctor in scope makes one; a patient cannot; the amount must match when paid.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.create_patient_charge('d0000000-0000-4000-8000-000000000001', null, 'price_test123', 'Follow-up consultation', 25000) $$, 'a doctor asks a patient in her care to pay');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.create_patient_charge('d0000000-0000-4000-8000-000000000001', null, 'price_test123', 'X', 100) $$, '42501', null, 'a patient cannot make one');
select is((select count(*)::int from public.patient_charges), 0, 'nor read them');
reset role;

-- The webhook: a wrong amount is refused, the right one marks it paid once.
update public.patient_charges set checkout_session_id = 'cs_test_1', status = 'sent', sent_at = now() where stripe_price_id = 'price_test123';
set local role service_role;
select throws_ok($$ select public.mark_patient_charge_paid((select id from public.patient_charges where stripe_price_id = 'price_test123'), 'cs_test_1', 'pi_test', 100) $$, '22023', null, 'a wrong amount is refused');
select is(public.mark_patient_charge_paid((select id from public.patient_charges where stripe_price_id = 'price_test123'), 'cs_test_1', 'pi_test', 25000), true, 'the right amount marks it paid');
select is(public.mark_patient_charge_paid((select id from public.patient_charges where stripe_price_id = 'price_test123'), 'cs_test_1', 'pi_test', 25000), false, 'and only once');
reset role;
select is((select status from public.patient_charges where stripe_price_id = 'price_test123'), 'paid', 'it reads as paid');

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.cancel_patient_charge((select id from public.patient_charges where stripe_price_id = 'price_test123')) $$, '22023', null, 'a paid request cannot be cancelled');
reset role;

select * from finish();
rollback;
