-- Specialist test reports are documents of kind "other" with a known type.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);
select has_column('public', 'documents', 'report_type', 'documents have a report type');
select ok(has_column_privilege('authenticated', 'public.documents', 'report_type', 'insert'), 'the team sets it when adding a file');
select ok(not has_column_privilege('authenticated', 'public.documents', 'report_type', 'update'), 'and cannot change it afterwards');
select throws_ok($$ insert into public.documents (patient_id, kind, report_type, title, storage_path, source) values ('d0000000-0000-4000-8000-000000000001', 'letter', 'gut', 'x', 'x/y.pdf', 'staff_upload') $$, '23514', null, 'only an "other" document can be a test report');
select * from finish();
rollback;
