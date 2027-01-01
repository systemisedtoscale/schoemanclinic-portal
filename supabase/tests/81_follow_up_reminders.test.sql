-- Follow-up reminders. Ids from supabase/seed.sql: Gina (doctor) a..01 / b..01, Priya (PA) a..03, admin a..06,
-- nurse a..07, Eleanor (patient) a..11 / d..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.follow_up_reminders'::regclass), 'row-level security is on and forced');
select ok(not has_table_privilege('anon', 'public.follow_up_reminders', 'select'), 'nobody signed out reads them');
select ok(not has_table_privilege('authenticated', 'public.follow_up_reminders', 'insert, update, delete'), 'nobody writes except through the function');
select ok(not has_function_privilege('anon', 'public.set_follow_up_reminder(uuid, uuid, date, date, text, text)', 'execute'), 'nobody signed out calls it');

insert into public.patient_profiles (id, clinic_ref, first_name, last_name, date_of_birth) values
  ('d8100000-0000-4000-8000-000000000001', 'TEST-81A', 'Test', 'Overdue', '1980-01-01'),
  ('d8100000-0000-4000-8000-000000000002', 'TEST-81B', 'Test', 'Later', '1980-01-01');
insert into public.appointments (id, patient_id, clinician_id, starts_at, duration_min, type, status, source) values
  ('f8100000-0000-4000-8000-000000000001', 'd8100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', now() - interval '50 days', 30, 'Follow-up', 'completed', 'clinic_hub'),
  ('f8100000-0000-4000-8000-000000000002', 'd8100000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', now() - interval '50 days', 30, 'Follow-up', 'completed', 'clinic_hub');
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
insert into public.clinical_notes (patient_id, author_id, title, body, sections) values
  ('d8100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Test 81', 'Test note', '{"follow_up_in":"6 weeks"}'),
  ('d8100000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Test 81', 'Test note', '{"follow_up_in":"6 months"}');
select lives_ok($$ select public.sign_clinical_note(id) from public.clinical_notes where patient_id::text like 'd81%' $$, 'two notes are signed');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select due_on from public.follow_up_reminder_list() where patient_id = 'd8100000-0000-4000-8000-000000000001'), ((now() - interval '50 days') at time zone 'Europe/London' + interval '6 weeks')::date, 'an overdue follow-up is listed with its date');
select is((select count(*)::int from public.follow_up_reminder_list() where patient_id = 'd8100000-0000-4000-8000-000000000002'), 0, 'one due in months is not');
select lives_ok($$ select public.set_follow_up_reminder('f8100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', private.london_today() - 3, null, 'no_answer', ' Left a message ') $$, 'a PA records the first reminder');
select lives_ok($$ select public.set_follow_up_reminder('f8100000-0000-4000-8000-000000000001', null, private.london_today() - 3, private.london_today(), 'interested', 'Left a message') $$, 'then the second, on the same row');
select results_eq(
  $$ select outcome, comment, second_reminder_on, owner_id from public.follow_up_reminders where appointment_id = 'f8100000-0000-4000-8000-000000000001' $$,
  $$ values ('interested', 'Left a message', private.london_today(), null::uuid) $$, 'one row holds both');
select throws_ok($$ select public.set_follow_up_reminder('f8100000-0000-4000-8000-000000000001', null, null, private.london_today(), null, null) $$, '22023', null, 'no second reminder without a first');
select throws_ok($$ select public.set_follow_up_reminder('f8100000-0000-4000-8000-000000000001', null, private.london_today() + 1, null, null, null) $$, '22023', null, 'or one in the future');
select throws_ok($$ select public.set_follow_up_reminder('f8100000-0000-4000-8000-000000000001', null, null, null, 'maybe', null) $$, '23514', null, 'or an answer not on the list');
reset role;

-- Who reads and records -----------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.follow_up_reminder_list() where patient_id = 'd8100000-0000-4000-8000-000000000001'), 1, 'a doctor reads the list');
select throws_ok($$ select public.set_follow_up_reminder('f8100000-0000-4000-8000-000000000001', null, null, null, null, null) $$, '42501', null, 'but records nothing');
select lives_ok($$ select public.log_admin_lists_view() $$, 'a doctor''s view is logged');
reset role;
select is((select actor_role::text from public.audit_log where entity = 'admin_lists' and actor_id = 'a0000000-0000-4000-8000-000000000001'), 'doctor', 'in the audit log');
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.follow_up_reminders), 0, 'a nurse reads none');
select throws_ok($$ select * from public.follow_up_reminder_list() $$, '42501', null, 'nor the list');
select throws_ok($$ select public.log_admin_lists_view() $$, '42501', null, 'nor opens the page');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.follow_up_reminders), 0, 'a patient reads none');
select throws_ok($$ select * from public.follow_up_reminder_list() $$, '42501', null, 'nor the list');
select throws_ok($$ select public.set_follow_up_reminder('f8100000-0000-4000-8000-000000000001', null, null, null, null, null) $$, '42501', null, 'nor records');
reset role;

-- Done by itself once booked --------------------------------------------------------------------------------------------

insert into public.appointments (patient_id, clinician_id, starts_at, duration_min, type, status, source) values ('d8100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', now() + interval '9 days', 30, 'Follow-up', 'booked', 'clinic_hub');
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select is((select next_starts_at is not null from public.follow_up_reminder_list() where patient_id = 'd8100000-0000-4000-8000-000000000001'), true, 'once booked it shows as done');
reset role;
select is((select count(*)::int from public.audit_log where entity = 'follow_up_reminders' and actor_id = 'a0000000-0000-4000-8000-000000000003'), 2, 'each change is in the audit log');

select * from finish();
rollback;
