-- Specialist tests under Labs (Dr Schoeman, 16 and 17 December 2026), and who the six-month invitation skips.
-- Ids from supabase/seed.sql: Eleanor (patient) d..01, account a..11; Gina (doctor) a..01, staff b..01;
-- Priya (PA) a..03, staff b..03; health coach a..05, staff b..05; admin a..06.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.specialist_tests'::regclass), 'row-level security is on and forced');
select ok(not has_table_privilege('anon', 'public.specialist_tests', 'select'), 'nobody signed out reads them');
select ok(not has_table_privilege('authenticated', 'public.specialist_tests', 'delete'), 'nobody deletes a test');
select ok(not has_column_privilege('authenticated', 'public.specialist_tests', 'reviewed_at', 'update'), 'the review time is set by the database');
select ok(not has_function_privilege('anon', 'public.pipeline_invite_exclusions()', 'execute'), 'nobody signed out reads who is skipped');

-- A PA adds a test as themselves, not as someone else.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok(
  $$ insert into public.specialist_tests (patient_id, provider, category, test_name, created_by)
     values ('d0000000-0000-4000-8000-000000000001', 'gutmap', 'gut', 'GutMap gut microbiome', 'b0000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'a PA cannot add a test in a doctor''s name'
);
select lives_ok(
  $$ insert into public.specialist_tests (patient_id, provider, category, test_name, created_by)
     values ('d0000000-0000-4000-8000-000000000001', 'gutmap', 'gut', 'Test68 GutMap', 'b0000000-0000-4000-8000-000000000003') $$,
  'a PA adds a GutMap test'
);
select throws_ok(
  $$ insert into public.specialist_tests (patient_id, provider, category, test_name, created_by)
     values ('d0000000-0000-4000-8000-000000000001', 'other', 'dna', 'Methylation', 'b0000000-0000-4000-8000-000000000003') $$,
  '23514', null, 'another provider needs its name'
);
select lives_ok($$ update public.specialist_tests set status = 'sample_sent' where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap') $$, 'a PA moves it on');
select throws_ok($$ update public.specialist_tests set status = 'reviewed' where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap') $$, '42501', null, 'but cannot mark it reviewed');
reset role;
select ok((select sample_sent_at is not null from public.specialist_tests where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap')), 'the time it reached the lab is kept');

-- A report from another patient's record cannot be linked; one from the same record can.
insert into public.documents (id, patient_id, kind, title, storage_path, source, uploaded_by, report_type)
values
  ('e6800000-0000-4000-8000-0000000000d1', 'd0000000-0000-4000-8000-000000000002', 'other', 'Another patient''s report', 'd0000000-0000-4000-8000-000000000002/test68.pdf', 'semble', 'a0000000-0000-4000-8000-000000000001', 'gut'),
  ('e6800000-0000-4000-8000-0000000000d2', 'd0000000-0000-4000-8000-000000000001', 'other', 'GutMap report', 'd0000000-0000-4000-8000-000000000001/test68.pdf', 'semble', 'a0000000-0000-4000-8000-000000000001', 'gut');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok(
  $$ update public.specialist_tests set report_document_id = 'e6800000-0000-4000-8000-0000000000d1' where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap') $$,
  '22023', null, 'a report from another record cannot be linked'
);
select lives_ok(
  $$ update public.specialist_tests set report_document_id = 'e6800000-0000-4000-8000-0000000000d2', status = 'results_in' where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap') $$,
  'a report from the same record is linked'
);
reset role;

-- A doctor marks it reviewed.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ update public.specialist_tests set status = 'reviewed' where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap') $$, 'a doctor marks it reviewed');
reset role;
select ok((select reviewed_at is not null and results_at is not null from public.specialist_tests where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap')), 'with the review and results times');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ update public.specialist_tests set status = 'results_in' where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap') $$, '42501', null, 'a PA cannot move a reviewed test back');
select throws_ok($$ update public.specialist_tests set report_document_id = '13000000-0000-4000-8000-000000000001' where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap') $$, '22023', null, 'a letter cannot be linked as the report');
reset role;

-- The health coach reads but does not add; a patient sees none.
select pg_temp.become('a0000000-0000-4000-8000-000000000005');
select is((select count(*)::int from public.specialist_tests where id = (select id from public.specialist_tests where test_name = 'Test68 GutMap')), 1, 'a health coach reads the test');
select throws_ok(
  $$ insert into public.specialist_tests (patient_id, provider, category, test_name, created_by)
     values ('d0000000-0000-4000-8000-000000000001', 'nordic', 'mycotoxins', 'Mycotoxin panel', 'b0000000-0000-4000-8000-000000000005') $$,
  '42501', null, 'a health coach cannot add one'
);
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.specialist_tests), 0, 'a patient sees no specialist tests');
reset role;

-- An archived test stays archived.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ update public.specialist_tests set archived_at = '2000-01-01' where test_name = 'Test68 GutMap' $$, 'a PA archives a test');
reset role;
select ok((select archived_at > now() - interval '1 minute' from public.specialist_tests where test_name = 'Test68 GutMap'), 'the archive time is the real time');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ update public.specialist_tests set archived_at = null where test_name = 'Test68 GutMap' $$, '42501', null, 'and cannot be brought back');
reset role;

-- Six-month invitation: someone invited in the last 90 days is skipped; only PAs and admins can ask.
insert into public.audit_log (actor_id, actor_role, action, entity, entity_id, metadata)
values ('a0000000-0000-4000-8000-000000000003', 'pa', 'tagged', 'patient_profiles', 'd0000000-0000-4000-8000-000000000001', jsonb_build_object('tag', 'not-seen-6-months'));
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select ok(exists (select 1 from public.pipeline_invite_exclusions() where patient_id = 'd0000000-0000-4000-8000-000000000001' and reason = 'recently_invited'), 'a patient invited this week is skipped');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select * from public.pipeline_invite_exclusions() $$, '42501', null, 'a doctor cannot read who is skipped');
reset role;

select * from finish();
rollback;
