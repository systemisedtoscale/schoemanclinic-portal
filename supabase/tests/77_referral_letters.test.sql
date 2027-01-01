-- Referral letters to a consultant, and a contact's speciality. Everyone here is fictional.
-- Ids from supabase/seed.sql: Gina (doctor) a..01 / b..01, second doctor a..02 / b..02, Priya (PA) a..03,
-- health coach a..05, admin a..06, nurse a..07, patients d..01 (signs in as a..11) and d..02,
-- whose appointment is f..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

-- The consultant list ------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ insert into public.contacts (kind, name, speciality, organisation, address, email, phone, created_by)
  values ('specialist', 'Dr Test Cardiologist', 'Cardiology', 'Example Hospital', '1 Example Street, London', 'cardiology@example.test', '020 7946 0000', 'b0000000-0000-4000-8000-000000000003') $$, 'a PA adds a consultant with a speciality');
select lives_ok($$ insert into public.contacts (kind, name, created_by) values ('pharmacy', 'Test Pharmacy 77', 'b0000000-0000-4000-8000-000000000003') $$, 'and a pharmacy');
select throws_ok($$ update public.contacts set speciality = '  ' where name = 'Dr Test Cardiologist' $$, '23514', null, 'a blank speciality is refused');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select results_eq($$ with changed as (update public.contacts set speciality = 'Adult cardiology' where name = 'Dr Test Cardiologist' returning 1) select count(*)::int from changed $$, $$ values (1) $$, 'an admin changes it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select speciality from public.contacts where name = 'Dr Test Cardiologist'), 'Adult cardiology', 'a nurse reads it');
select results_eq($$ with changed as (update public.contacts set speciality = 'X' where name = 'Dr Test Cardiologist' returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'but does not change it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.contacts), 0, 'a patient reads no contacts');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.contacts (kind, name, created_by) values ('doctor', 'Dr Test Leaver', 'b0000000-0000-4000-8000-000000000001') $$, 'a doctor adds a second');
select lives_ok($$ update public.contacts set archived_at = now() where name = 'Dr Test Leaver' $$, 'and archives them');
reset role;
-- The nightly copy leaves the speciality as it was.
update public.contacts set ghl_contact_id = 'ghl_test_cardiologist' where name = 'Dr Test Cardiologist';
set local role service_role;
select lives_ok($$ select public.save_ghl_contact('ghl_test_cardiologist', 'specialist', 'Dr Test Cardiologist', 'Example Hospital', '', '') $$, 'the nightly copy runs');
reset role;
select is((select speciality from public.contacts where name = 'Dr Test Cardiologist'), 'Adult cardiology', 'and keeps the speciality');

-- Who may write one ---------------------------------------------------------------------------------------------

select ok(not has_column_privilege('authenticated', 'public.letters', 'kind', 'update'), 'nobody changes a letter''s kind');
select ok(not has_column_privilege('authenticated', 'public.letters', 'patient_details', 'update'), 'nor writes the patient''s details by hand');
select ok(not has_column_privilege('authenticated', 'public.letters', 'recipient_name', 'update'), 'nor the recipient');
select ok(not has_function_privilege('authenticated', 'private.letter_recipient_check()', 'execute'), 'the check is not called directly');

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ insert into public.letters (patient_id, author_id, kind, title, content) values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 'referral', 'PA 77', '{}') $$, '42501', null, 'a PA does not write a referral');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.letters (patient_id, author_id, kind, title, content) values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'referral', 'Referral 77', '{"greeting":"Dear colleague,"}') $$, 'a doctor starts one');
select throws_ok($$ insert into public.letters (patient_id, author_id, kind, title, content) values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'other', 'X', '{}') $$, '23514', null, 'an unknown kind is refused');
select lives_ok($$ insert into public.letters (patient_id, author_id, title, content) values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Consultation 77', '{"summary":"Hello."}') $$, 'and a consultation letter');
select is((select kind from public.letters where title = 'Consultation 77'), 'consultation', 'which is what a letter is unless told otherwise');

-- The consultant --------------------------------------------------------------------------------------------------

select throws_ok($$ update public.letters set contact_id = (select id from public.contacts where name = 'Test Pharmacy 77') where title = 'Referral 77' $$, '22023', null, 'a pharmacy is not a consultant');
select throws_ok($$ update public.letters set contact_id = (select id from public.contacts where name = 'Dr Test Leaver') where title = 'Referral 77' $$, '22023', null, 'nor is someone archived');
select throws_ok($$ update public.letters set contact_id = (select id from public.contacts where name = 'Dr Test Cardiologist') where title = 'Consultation 77' $$, '23514', null, 'a letter to the patient has no consultant');
select lives_ok($$ insert into public.supplements (name, supplier, link, discount_code) values ('Test Zinc 77', 'Example Shop', 'https://shop.example.test/zinc', 'EXAMPLE') $$, 'there is a supplement on the list');
select throws_ok($$ update public.letters set supplement_ids = array[(select id from public.supplements where name = 'Test Zinc 77')] where title = 'Referral 77' $$, '23514', null, 'a referral never links to a shop');

-- Signing ---------------------------------------------------------------------------------------------------------

select throws_ok($$ select public.sign_letter((select id from public.letters where title = 'Referral 77')) $$, '22023', 'Write the letter before signing it.', 'an empty referral is not signed');
select lives_ok($$ update public.letters set content = '{"greeting":"Dear colleague,","supplements":"Zinc"}' where title = 'Referral 77' $$, 'a part that is not printed is written');
select throws_ok($$ select public.sign_letter((select id from public.letters where title = 'Referral 77')) $$, '22023', 'Write the letter before signing it.', 'it does not count');
select lives_ok($$ update public.letters set content = '{"request":"Please advise [check]."}' where title = 'Referral 77' $$, 'the request is written');
select throws_ok($$ select public.sign_letter((select id from public.letters where title = 'Referral 77')) $$, '22023', 'Choose the consultant this letter is for, then sign.', 'not without a consultant');
select lives_ok($$ update public.letters set contact_id = (select id from public.contacts where name = 'Dr Test Cardiologist') where title = 'Referral 77' $$, 'the doctor chooses one');
select throws_like($$ select public.sign_letter((select id from public.letters where title = 'Referral 77')) $$, '%square brackets%', 'not while a mark is left to check');
select lives_ok($$ update public.letters set content = '{"request":"Please advise."}' where title = 'Referral 77' $$, 'the doctor completes it');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select throws_ok($$ select public.sign_letter((select id from public.letters where title = 'Referral 77')) $$, '42501', null, 'another doctor cannot sign it');
select results_eq($$ with changed as (update public.letters set contact_id = null where title = 'Referral 77' returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'nor change who it is for');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.sign_letter((select id from public.letters where title = 'Referral 77')) $$, 'its author signs it');
select is((select recipient_name from public.letters where title = 'Referral 77'), 'Dr Test Cardiologist', 'addressed to the consultant');
select is((select recipient_address from public.letters where title = 'Referral 77'), E'Adult cardiology\nExample Hospital\n1 Example Street, London', 'with their speciality, hospital and address');
select is((select patient_details from public.letters where title = 'Referral 77'), E'Eleanor Hart\nDate of birth: 14 March 1974\n1 Example Mews, London, W1G 0AA, United Kingdom', 'and says who it is about');

select lives_ok($$ select public.sign_letter((select id from public.letters where title = 'Consultation 77')) $$, 'a consultation letter is signed as before');
select is((select recipient_name from public.letters where title = 'Consultation 77'), 'Eleanor Hart', 'addressed to the patient');
select is((select patient_details from public.letters where title = 'Consultation 77'), null, 'with nothing added');

-- The signed letter keeps what it was signed with.
select lives_ok($$ update public.contacts set name = 'Dr Changed', address = 'Elsewhere' where name = 'Dr Test Cardiologist' $$, 'the contact changes later');
select is((select recipient_name from public.letters where title = 'Referral 77'), 'Dr Test Cardiologist', 'the signed letter does not');
reset role;
select throws_ok($$ update public.letters set contact_id = null where title = 'Referral 77' $$, '42501', null, 'nobody changes who a signed letter is for, whoever asks');
select is((select count(*)::int from public.contact_sends s join public.letters l on l.id = s.letter_id where l.title = 'Referral 77'), 0, 'and signing sent nothing');

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.letters), 0, 'the patient reads none of it here');
reset role;

-- Sending is a separate step, by the route that was already there.
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select throws_ok($$ select * from public.start_contact_send((select id from public.contacts where name = 'Dr Changed'), (select id from public.letters where title = 'Referral 77'), null) $$, '42501', null, 'a nurse does not send it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select recipient_email from public.start_contact_send((select id from public.contacts where name = 'Dr Changed'), (select id from public.letters where title = 'Referral 77'), null)), 'cardiology@example.test', 'a PA starts the sending');
reset role;

-- The follow-up list ------------------------------------------------------------------------------------------------

insert into public.letters (id, patient_id, author_id, appointment_id, kind, contact_id, title, content)
values ('e9770000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'f0000000-0000-4000-8000-000000000001', 'referral', (select id from public.contacts where name = 'Dr Changed'), 'Follow-up 77', '{"request":"Please see them."}');
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.sign_letter('e9770000-0000-4000-8000-000000000001') $$, 'a referral from the follow-up list is signed');
reset role;
select is((select status from public.appointment_actions where appointment_id = 'f0000000-0000-4000-8000-000000000001' and kind = 'referral'), 'in_progress', 'the Referral step waits for it to be sent');
select is((select count(*)::int from public.appointment_actions where appointment_id = 'f0000000-0000-4000-8000-000000000001' and kind = 'letter' and status = 'done'), 0, 'and the Letter step is not ticked by it');

select * from finish();
rollback;
