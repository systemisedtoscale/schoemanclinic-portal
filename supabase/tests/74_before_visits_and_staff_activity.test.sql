-- The checks before a visit (PAs and admins) and the team's activity (admins). Ids from supabase/seed.sql:
-- Eleanor (patient) d..01, account a..11; Gina (doctor) a..01; Priya (PA) a..03; admin a..06.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok(not has_function_privilege('anon', 'public.before_visit_checks()', 'execute'), 'anon cannot read the checks');
select ok(not has_function_privilege('anon', 'public.staff_activity()', 'execute'), 'anon cannot read the team activity');

insert into public.appointments (id, patient_id, starts_at, duration_min, type, status, source, bloods_needed) values
  ('f0000000-0000-4000-8000-0000000000a1', 'd0000000-0000-4000-8000-000000000001', now() + interval '3 days', 30, 'Follow-up', 'booked', 'clinic_hub', false),
  ('f0000000-0000-4000-8000-0000000000a2', 'd0000000-0000-4000-8000-000000000001', now() + interval '30 days', 30, 'Follow-up', 'booked', 'clinic_hub', false);

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select * from public.before_visit_checks() $$, '42501', null, 'a patient cannot read the checks');
select throws_ok($$ select * from public.staff_activity() $$, '42501', null, 'a patient cannot read the team activity');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select * from public.before_visit_checks() $$, '42501', null, 'nor can a doctor read the checks');
select throws_ok($$ select * from public.staff_activity() $$, '42501', null, 'nor can a doctor read the team activity');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.before_visit_checks() where appointment_id = 'f0000000-0000-4000-8000-0000000000a1'), 1, 'a PA sees a visit in three days');
select is((select count(*)::int from public.before_visit_checks() where appointment_id = 'f0000000-0000-4000-8000-0000000000a2'), 0, 'but not one in thirty');
select is((select bloods_missing from public.before_visit_checks() where appointment_id = 'f0000000-0000-4000-8000-0000000000a1'), false, 'bloods are not missing when the visit needs none');
select throws_ok($$ select * from public.staff_activity() $$, '42501', null, 'a PA cannot read the team activity');
reset role;
select is(
  (select r.id is null from public.patient_profiles p left join public.patient_registrations r on r.patient_id = p.id where p.id = 'd0000000-0000-4000-8000-000000000001'),
  (select consent_missing from (select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}', true)) s, private.before_visit_checks() where appointment_id = 'f0000000-0000-4000-8000-0000000000a1'),
  'consent shows as missing exactly when no form was signed'
);

select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select lives_ok($$ select * from public.before_visit_checks() $$, 'an admin reads the checks');
select cmp_ok((select count(*)::int from public.staff_activity()), '>', 0, 'an admin reads the team activity');
select is((select count(*)::int from public.staff_activity()), (select count(distinct staff_id)::int from public.staff_activity()), 'each team member once');
reset role;

select * from finish();
rollback;
