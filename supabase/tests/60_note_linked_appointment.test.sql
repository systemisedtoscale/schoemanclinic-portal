begin;
select plan(4);

select has_trigger('public', 'clinical_notes', 'clinical_notes_appointment_check', 'a draft''s linked appointment is checked on change');
select ok(has_column_privilege('authenticated', 'public.clinical_notes', 'appointment_id', 'UPDATE'), 'staff can link a draft to an appointment');
select ok(not has_column_privilege('authenticated', 'public.clinical_notes', 'patient_id', 'UPDATE'), 'a note still cannot move to another patient');
select ok(not has_function_privilege('authenticated', 'private.clinical_note_appointment_check()', 'EXECUTE'), 'the check is not callable directly');

select * from finish();
rollback;
