-- The medical history questionnaire (Dr Schoeman, 16 December 2026): asked once, after registration, by the patient
-- or a guardian who can act for them; permanent; read by the patient and the team in scope.
-- Ids from supabase/seed.sql: Eleanor (patient) d..01, account a..11; Thomas (patient) d..02, account a..12;
-- Gina (doctor, Eleanor's care team) a..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select has_table('public', 'patient_questionnaires', 'the questionnaire table exists');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.patient_questionnaires'::regclass), 'with row-level security enabled and forced');
select ok(not has_table_privilege('authenticated', 'public.patient_questionnaires', 'insert'), 'nobody writes it directly');
select ok(not has_function_privilege('anon', 'public.submit_questionnaire(jsonb)', 'execute'), 'anon cannot submit it');
select ok(not has_function_privilege('anon', 'public.my_questionnaire(uuid)', 'execute'), 'or read it');

create temp table answers as select '[{"question": "Your concerns and goals: What are your main health concerns?", "answer": "Fatigue"}]'::jsonb as a;
grant select on answers to public;

-- Before registration, nothing is asked.
select pg_temp.become('a0000000-0000-4000-8000-000000000012');
select is((select needed from public.my_questionnaire()), false, 'a patient who has not registered is not asked yet');
select throws_ok(
  $$ select public.submit_questionnaire(jsonb_build_object('sex', 'M', 'answers', (select a from answers), 'declared', true, 'declared_name', 'Thomas Test', 'version', '2026-12')) $$,
  '22023', 'Complete the registration form first.', 'and cannot send it'
);
reset role;

-- Registered: Eleanor answers it once.
insert into public.patient_registrations (patient_id, submitted_by, version, next_of_kin_name, next_of_kin_relationship, next_of_kin_phone, gp_name, gp_practice, occupation, main_reason, concern_duration, health_goals, identity_path)
select 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000011', 'test', 'a', 'b', '07700 900222', 'c', 'd', 'e', 'f', 'g', 'h', 'd0000000-0000-4000-8000-000000000001/f1000000-0000-4000-8000-0000000000aa.png'
where not exists (select 1 from public.patient_registrations where patient_id = 'd0000000-0000-4000-8000-000000000001');
update public.patient_profiles set sex = 'F' where id = 'd0000000-0000-4000-8000-000000000001';

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select needed from public.my_questionnaire()), true, 'a registered patient is asked');
select throws_ok(
  $$ select public.submit_questionnaire(jsonb_build_object('sex', 'F', 'answers', (select a from answers), 'declared', false, 'declared_name', 'Eleanor Test')) $$,
  '22023', 'Confirm the declaration and type your full name.', 'the declaration is needed'
);
select throws_ok(
  $$ select public.submit_questionnaire(jsonb_build_object('sex', 'M', 'answers', (select a from answers), 'declared', true, 'declared_name', 'Eleanor Test')) $$,
  '22023', 'Choose your sex at birth.', 'the men''s part cannot be sent for a woman on the record'
);
select throws_ok(
  $$ select public.submit_questionnaire(jsonb_build_object('sex', 'F', 'answers', '[]'::jsonb, 'declared', true, 'declared_name', 'Eleanor Test')) $$,
  '22023', 'Answer every question marked as needed.', 'answers are needed'
);
select throws_ok(
  $$ select public.submit_questionnaire(jsonb_build_object('patient_id', 'd0000000-0000-4000-8000-000000000002', 'sex', 'M', 'answers', (select a from answers), 'declared', true, 'declared_name', 'Eleanor Test')) $$,
  '42501', null, 'a patient cannot send it for someone else'
);
select lives_ok(
  $$ select public.submit_questionnaire(jsonb_build_object('sex', 'F', 'answers', (select a from answers), 'declared', true, 'declared_name', 'Eleanor Test', 'version', '2026-12')) $$,
  'a complete questionnaire is accepted'
);
select throws_ok(
  $$ select public.submit_questionnaire(jsonb_build_object('sex', 'F', 'answers', (select a from answers), 'declared', true, 'declared_name', 'Eleanor Test')) $$,
  '22023', 'This form is already complete.', 'once only'
);
select is((select needed from public.my_questionnaire()), false, 'and is no longer asked');
select is((select count(*)::int from public.patient_questionnaires), 1, 'the patient reads their own');
reset role;

select is((select kind::text from public.form_submissions where source_id = (select id from public.patient_questionnaires where patient_id = 'd0000000-0000-4000-8000-000000000001')), 'questionnaire', 'the answers are kept as a submitted form');

select pg_temp.become('a0000000-0000-4000-8000-000000000012');
select is((select count(*)::int from public.patient_questionnaires), 0, 'another patient reads none');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.patient_questionnaires where patient_id = 'd0000000-0000-4000-8000-000000000001'), 1, 'a doctor on the care team reads it');
reset role;

select throws_ok($$ update public.patient_questionnaires set declared_name = 'x' $$, '42501', null, 'it is permanent');
select throws_ok($$ delete from public.patient_questionnaires $$, '42501', null, 'and cannot be removed');

select * from finish();
rollback;
