-- The waiting list for a different time. Ids from supabase/seed.sql: Gina (doctor) a..01 / b..01, second doctor
-- b..02, Priya (PA) a..03, admin a..06, nurse a..07, Eleanor (patient) a..11 / d..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.waiting_list'::regclass), 'row-level security is on and forced');
select ok(not has_table_privilege('anon', 'public.waiting_list', 'select'), 'nobody signed out reads it');
select ok(not has_table_privilege('authenticated', 'public.waiting_list', 'delete'), 'nobody deletes from it');
select ok(not has_column_privilege('authenticated', 'public.waiting_list', 'added_by', 'insert'), 'nobody names someone else as the author');
select ok(not has_column_privilege('authenticated', 'public.waiting_list', 'patient_id', 'update'), 'an entry never changes patient');
select ok(not has_function_privilege('anon', 'public.open_waiting_list()', 'execute'), 'nor does anyone signed out read the list');

insert into public.clinician_availability (staff_id, weekday, start_time, end_time)
select 'b0000000-0000-4000-8000-000000000001', d, '08:00', '20:00' from generate_series(1, 7) d;
create function pg_temp.slot(_days int, _hour text) returns timestamptz language sql as $$
  select ((private.london_today() + _days)::text || ' ' || _hour)::timestamp at time zone 'Europe/London';
$$;
insert into public.patient_profiles (id, clinic_ref, first_name, last_name, date_of_birth) values
  ('d8000000-0000-4000-8000-000000000001', 'TEST-80A', 'Test', 'Waiting', '1980-01-01'),
  ('d8000000-0000-4000-8000-000000000002', 'TEST-80B', 'Test', 'Other', '1980-01-01');
insert into public.appointments (id, patient_id, clinician_id, starts_at, duration_min, type, status, source, bloods_needed) values
  ('f8000000-0000-4000-8000-000000000001', 'd8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.slot(60, '10:00'), 45, 'Follow-up', 'booked', 'clinic_hub', true),
  ('f8000000-0000-4000-8000-000000000002', 'd8000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', pg_temp.slot(60, '12:00'), 30, 'Follow-up', 'booked', 'clinic_hub', false),
  ('f8000000-0000-4000-8000-000000000003', 'd8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', now() - interval '20 days', 30, 'Follow-up', 'completed', 'clinic_hub', false);

-- Adding ------------------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ insert into public.waiting_list (patient_id, appointment_id, clinician_id, wants, priority) values ('d8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'earlier', 'high') $$, 'a PA adds a patient');
select throws_ok($$ insert into public.waiting_list (patient_id, appointment_id, wants) values ('d8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 'later') $$, '23505', null, 'once for each booking');
select throws_ok($$ insert into public.waiting_list (patient_id, appointment_id, wants) values ('d8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000002', 'earlier') $$, '42501', null, 'never against someone else''s booking');
select throws_ok($$ insert into public.waiting_list (patient_id, appointment_id, wants) values ('d8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000003', 'earlier') $$, '42501', null, 'or a past one');
select throws_ok($$ insert into public.waiting_list (patient_id, wants) values ('d8000000-0000-4000-8000-000000000002', 'earlier') $$, '23514', null, 'earlier needs a booking to be earlier than');
select lives_ok($$ insert into public.waiting_list (patient_id, wants, duration_min) values ('d8000000-0000-4000-8000-000000000002', 'any', 60) $$, 'any time does not');
select throws_ok($$ insert into public.waiting_list (patient_id, wants) values ('d8000000-0000-4000-8000-000000000002', 'any') $$, '23505', null, 'nobody waits twice for any doctor');
select results_eq(
  $$ select patient_id, duration_min, bloods_in from public.open_waiting_list() where patient_id in ('d8000000-0000-4000-8000-000000000001', 'd8000000-0000-4000-8000-000000000002') $$,
  $$ values ('d8000000-0000-4000-8000-000000000001'::uuid, 45, false), ('d8000000-0000-4000-8000-000000000002'::uuid, 60, null) $$,
  'most urgent first, with the length and bloods of the booking');
reset role;
select is((select added_by from public.waiting_list where patient_id = 'd8000000-0000-4000-8000-000000000001'), 'a0000000-0000-4000-8000-000000000003'::uuid, 'who added it is kept');

-- Who reads and keeps it ------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.open_waiting_list() where patient_id::text like 'd80%'), 2, 'a doctor reads the list');
select throws_ok($$ insert into public.waiting_list (patient_id, wants, clinician_id) values ('d8000000-0000-4000-8000-000000000001', 'any', 'b0000000-0000-4000-8000-000000000002') $$, '42501', null, 'but does not add to it');
select results_eq($$ with changed as (update public.waiting_list set priority = 'low' returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'or change it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.waiting_list), 0, 'a nurse reads none of it');
select throws_ok($$ select * from public.open_waiting_list() $$, '42501', null, 'by either route');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.waiting_list), 0, 'a patient reads none of it');
select throws_ok($$ select * from public.open_waiting_list() $$, '42501', null, 'by either route');
select throws_ok($$ insert into public.waiting_list (patient_id, wants) values ('d0000000-0000-4000-8000-000000000001', 'any') $$, '42501', null, 'and cannot add themselves');
reset role;

-- Offers ----------------------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select throws_ok($$ update public.waiting_list set response = 'accepted' where patient_id = 'd8000000-0000-4000-8000-000000000001' $$, '23514', null, 'an answer needs an offer');
select lives_ok($$ update public.waiting_list set contacted_on = current_date, offered_starts_at = now() + interval '5 days', offered_clinician_id = 'b0000000-0000-4000-8000-000000000001', response = 'accepted' where patient_id = 'd8000000-0000-4000-8000-000000000001' $$, 'an admin records the offer and the answer');
select throws_ok($$ update public.waiting_list set closed_at = now(), closed_reason = 'moved' where patient_id = 'd8000000-0000-4000-8000-000000000001' $$, '42501', null, 'nobody says by hand that a booking closed it');
reset role;

-- Closing by itself ------------------------------------------------------------------------------------------------

select set_config('test.to', pg_temp.slot(40, '11:00')::text, true);
select set_config('test.wrong', pg_temp.slot(80, '11:00')::text, true);
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.move_appointment('f8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', current_setting('test.wrong')::timestamptz) $$, 'the clinic moves it later');
select is((select count(*)::int from public.waiting_list where patient_id = 'd8000000-0000-4000-8000-000000000001' and closed_at is null), 1, 'someone who wants an earlier time is still waiting');
select lives_ok($$ select public.move_appointment('f8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', current_setting('test.to')::timestamptz) $$, 'the appointment is moved');
select is((select closed_reason from public.waiting_list where patient_id = 'd8000000-0000-4000-8000-000000000001'), 'moved', 'and the entry closes');
select results_eq($$ with changed as (update public.waiting_list set comment = 'x' where patient_id = 'd8000000-0000-4000-8000-000000000001' returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'a closed entry is final');
select lives_ok($$ insert into public.waiting_list (patient_id, appointment_id, clinician_id, wants) values ('d8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'earlier') $$, 'they can wait again');
select lives_ok($$ select public.cancel_appointment('f8000000-0000-4000-8000-000000000001') $$, 'their booking is cancelled');
select is((select count(*)::int from public.open_waiting_list() where patient_id = 'd8000000-0000-4000-8000-000000000001' and current_status = 'cancelled'), 1, 'they are still waiting');
reset role;
-- A new booking with another doctor is not the one they wait for; one with theirs is.
insert into public.appointments (patient_id, clinician_id, starts_at, duration_min, type, status, source) values ('d8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', pg_temp.slot(41, '10:00'), 30, 'Follow-up', 'booked', 'clinic_hub');
select is((select count(*)::int from public.waiting_list where patient_id = 'd8000000-0000-4000-8000-000000000001' and closed_at is null), 1, 'a booking with another clinician leaves them waiting');
insert into public.appointments (patient_id, clinician_id, starts_at, duration_min, type, status, source) values ('d8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.slot(41, '12:00'), 30, 'Follow-up', 'booked', 'clinic_hub');
select is((select count(*)::int from public.waiting_list where patient_id = 'd8000000-0000-4000-8000-000000000001' and closed_reason = 'booked'), 1, 'one with theirs closes it');
select is((select closed_at from public.waiting_list where patient_id = 'd8000000-0000-4000-8000-000000000002'), null, 'nobody else''s entry closes');

-- Booked the new time first, then cancelled the old one.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ insert into public.waiting_list (patient_id, appointment_id, wants) values ('d8000000-0000-4000-8000-000000000002', 'f8000000-0000-4000-8000-000000000002', 'later') $$, 'an entry for any doctor against a booking');
reset role;
insert into public.appointments (patient_id, clinician_id, starts_at, duration_min, type, status, source) values ('d8000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', pg_temp.slot(70, '10:00'), 30, 'Follow-up', 'booked', 'clinic_hub');
select is((select closed_reason from public.waiting_list where patient_id = 'd8000000-0000-4000-8000-000000000002' and appointment_id is null), 'booked', 'the booking answers the entry with none behind it');
select is((select closed_reason from public.waiting_list where appointment_id = 'f8000000-0000-4000-8000-000000000002'), null, 'but not yet the one whose booking still stands');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.cancel_appointment('f8000000-0000-4000-8000-000000000002') $$, 'the old one is cancelled');
select is((select closed_reason from public.waiting_list where appointment_id = 'f8000000-0000-4000-8000-000000000002'), 'booked', 'and the entry closes');
select lives_ok($$ insert into public.waiting_list (patient_id, wants) values ('d8000000-0000-4000-8000-000000000002', 'any') $$, 'an entry added by mistake');
select lives_ok($$ update public.waiting_list set closed_at = now(), closed_reason = 'removed' where patient_id = 'd8000000-0000-4000-8000-000000000002' and closed_at is null $$, 'is taken off by hand, and kept');
reset role;
select ok(exists (select 1 from public.audit_log where entity = 'waiting_list' and action = 'created' and actor_id = 'a0000000-0000-4000-8000-000000000003'), 'all of it is in the audit log');

select * from finish();
rollback;
