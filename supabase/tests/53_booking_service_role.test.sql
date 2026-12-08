-- The service role reads appointment types and hours for /book and reminders, and only reads them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
select ok(has_table_privilege('service_role', 'public.appointment_types', 'select'), 'the server reads appointment types');
select ok(has_table_privilege('service_role', 'public.clinician_availability', 'select'), 'and clinicians'' hours');
select ok(not has_table_privilege('service_role', 'public.appointment_types', 'delete'), 'but never deletes appointment types');
select ok(not has_table_privilege('service_role', 'public.clinician_availability', 'delete'), 'or hours');
select ok(not has_table_privilege('service_role', 'public.appointment_types', 'insert') and not has_table_privilege('service_role', 'public.appointment_types', 'update'), 'or adds or changes them');
select ok(not has_table_privilege('service_role', 'public.clinician_availability', 'insert') and not has_table_privilege('service_role', 'public.clinician_availability', 'update'), 'or the hours');
select ok(not has_table_privilege('anon', 'public.appointment_types', 'select'), 'nobody signed out reads them directly');
select ok(not has_table_privilege('anon', 'public.clinician_availability', 'select'), 'or the hours');
select * from finish();
rollback;
