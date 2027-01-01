-- Moved and cancelled appointments, kept by themselves. Ids from supabase/seed.sql: Gina (doctor) a..01 / b..01,
-- second doctor b..02, Priya (PA) a..03, admin a..06, nurse a..07, Eleanor (patient) a..11 / d..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.appointment_changes'::regclass), 'row-level security is on and forced');
select ok(not has_table_privilege('anon', 'public.appointment_changes', 'select'), 'nobody signed out reads the changes');
select ok(not has_table_privilege('authenticated', 'public.appointment_changes', 'insert'), 'nobody writes one by hand');
select ok(not has_table_privilege('authenticated', 'public.appointment_changes', 'delete'), 'nobody deletes one');
select ok(not has_column_privilege('authenticated', 'public.appointment_changes', 'changed_by', 'update'), 'nobody changes who did it');
select ok(not has_column_privilege('authenticated', 'public.appointment_changes', 'from_starts_at', 'update'), 'or the time it left');
select ok(not has_function_privilege('anon', 'public.cancel_appointment(uuid, text)', 'execute'), 'nobody signed out cancels');
select ok(not has_function_privilege('anon', 'public.appointment_change_list()', 'execute'), 'or reads the list');

insert into public.clinician_availability (staff_id, weekday, start_time, end_time)
select s, d, '08:00', '20:00' from unnest(array['b0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000002'::uuid]) s, generate_series(1, 7) d;
create function pg_temp.slot(_days int, _hour text) returns timestamptz language sql as $$
  select ((private.london_today() + _days)::text || ' ' || _hour)::timestamp at time zone 'Europe/London';
$$;
-- A patient of her own, so nothing in the seed counts as a new booking.
insert into public.patient_profiles (id, clinic_ref, first_name, last_name, date_of_birth) values ('d7900000-0000-4000-8000-000000000001', 'TEST-79', 'Test', 'Changes', '1980-01-01');
insert into public.appointments (id, patient_id, clinician_id, starts_at, duration_min, type, status, source) values
  ('f7900000-0000-4000-8000-000000000001', 'd7900000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.slot(60, '10:00'), 30, 'Follow-up', 'confirmed', 'clinic_hub'),
  ('f7900000-0000-4000-8000-000000000002', 'd7900000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', pg_temp.slot(61, '10:00'), 30, 'Follow-up', 'booked', 'clinic_hub');

-- A move ------------------------------------------------------------------------------------------------------

select set_config('test.to', pg_temp.slot(62, '11:00')::text, true);
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.move_appointment('f7900000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', current_setting('test.to')::timestamptz) $$, 'a PA moves a booking');
select results_eq(
  $$ select kind, from_clinician_id, to_clinician_id, to_starts_at, changed_by from public.appointment_changes where appointment_id = 'f7900000-0000-4000-8000-000000000001' $$,
  $$ values ('moved', 'b0000000-0000-4000-8000-000000000001'::uuid, 'b0000000-0000-4000-8000-000000000002'::uuid, current_setting('test.to')::timestamptz, 'a0000000-0000-4000-8000-000000000003'::uuid) $$,
  'the move is kept with who did it, and read by a PA');
reset role;
select is((select from_starts_at from public.appointment_changes where appointment_id = 'f7900000-0000-4000-8000-000000000001'), pg_temp.slot(60, '10:00'), 'with the time it left');
update public.appointments set video_link = 'https://meet.google.com/abc-defg-hij' where id = 'f7900000-0000-4000-8000-000000000001';
update public.appointments set status = 'booked' where id = 'f7900000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.appointment_changes where appointment_id = 'f7900000-0000-4000-8000-000000000001'), 1, 'a link or a confirmation is not a change');

-- A cancellation ------------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.cancel_appointment('f7900000-0000-4000-8000-000000000001', 'x') $$, '42501', null, 'a patient cannot cancel');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ select public.cancel_appointment('f7900000-0000-4000-8000-000000000001', repeat('x', 301)) $$, '22023', null, 'a long reason is refused');
select lives_ok($$ select public.cancel_appointment('f7900000-0000-4000-8000-000000000001', '  Away that week ') $$, 'a PA cancels with a reason');
select is((select next_starts_at is not null from public.appointment_change_list() where appointment_id = 'f7900000-0000-4000-8000-000000000001' and kind = 'cancelled'), true, 'the list shows the other booking still to come');
select lives_ok($$ select public.cancel_appointment('f7900000-0000-4000-8000-000000000002') $$, 'the reason is optional');
select is((select count(*)::int from public.appointment_change_list() where patient_id = 'd7900000-0000-4000-8000-000000000001' and kind = 'cancelled' and next_starts_at is null), 2, 'then both show no new booking');
reset role;
select is((select reason from public.appointment_changes where appointment_id = 'f7900000-0000-4000-8000-000000000001' and kind = 'cancelled'), 'Away that week', 'the reason is kept, tidied');
select is((select reason from public.appointment_changes where appointment_id = 'f7900000-0000-4000-8000-000000000002'), null, 'and never carries over to the next one');

-- Who keeps and reads it ------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.appointment_changes where patient_id = 'd7900000-0000-4000-8000-000000000001'), 3, 'a doctor reads the changes');
select is((select count(*)::int from public.appointment_change_list() where patient_id = 'd7900000-0000-4000-8000-000000000001'), 3, 'and the list');
select results_eq($$ with changed as (update public.appointment_changes set comment = 'x' returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'but changes nothing');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.appointment_changes), 0, 'a nurse reads none');
select throws_ok($$ select * from public.appointment_change_list() $$, '42501', null, 'nor the list');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.appointment_changes), 0, 'a patient reads none');
select throws_ok($$ select * from public.appointment_change_list() $$, '42501', null, 'nor the list');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select results_eq(
  $$ with changed as (update public.appointment_changes set contacted_on = current_date, comment = 'Will ring back', archived_at = now() where appointment_id = 'f7900000-0000-4000-8000-000000000002' returning 1) select count(*)::int from changed $$,
  $$ values (1) $$, 'an admin records the contact and closes it');
reset role;
select ok(exists (select 1 from public.audit_log where entity = 'appointment_changes' and action = 'updated' and actor_id = 'a0000000-0000-4000-8000-000000000006'), 'in the audit log');

select * from finish();
rollback;
