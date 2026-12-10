-- Exporting results as a PDF is logged first: staff for patients in their care, patients for released reports only.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok(not has_function_privilege('anon', 'public.log_results_export(uuid, uuid[])', 'execute'), 'nobody signed out logs an export');

-- The doctor exports a released and a reviewed report.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.log_results_export('d0000000-0000-4000-8000-000000000001', array['14000000-0000-4000-8000-000000000001', '14000000-0000-4000-8000-000000000004']::uuid[]) $$, 'a doctor exports reviewed results');
select throws_ok($$ select public.log_results_export('d0000000-0000-4000-8000-000000000001', array['14000000-0000-4000-8000-000000000011']::uuid[]) $$, '22023', null, 'but not another patient''s report under this patient');
select throws_ok($$ select public.log_results_export('d0000000-0000-4000-8000-000000000001', '{}'::uuid[]) $$, '22023', null, 'nor an empty export');
reset role;
select is((select count(*)::int from public.audit_log where action = 'exported' and entity = 'lab_reports' and entity_id = 'd0000000-0000-4000-8000-000000000001'), 1, 'the export is in the activity log');
select is((select metadata ->> 'by' from public.audit_log where action = 'exported' and entity = 'lab_reports' limit 1), 'clinic', 'marked as by the clinic');

-- Eleanor exports her released report, not the one waiting for release, and not someone else's.
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select lives_ok($$ select public.log_results_export('d0000000-0000-4000-8000-000000000001', array['14000000-0000-4000-8000-000000000003']::uuid[]) $$, 'a patient exports released results');
select throws_ok($$ select public.log_results_export('d0000000-0000-4000-8000-000000000001', array['14000000-0000-4000-8000-000000000004']::uuid[]) $$, '22023', null, 'but not results waiting for release');
select throws_ok($$ select public.log_results_export('d0000000-0000-4000-8000-000000000003', array['14000000-0000-4000-8000-000000000011']::uuid[]) $$, '42501', null, 'nor another patient''s');
reset role;
select is((select count(*)::int from public.audit_log where action = 'exported' and entity = 'lab_reports' and metadata ->> 'by' = 'patient'), 1, 'the patient''s export is logged too');

select * from finish();
rollback;
