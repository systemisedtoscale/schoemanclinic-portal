-- Structured notes keep their sections; a signed note stays final. GoHighLevel admin notes are for the server only.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select has_column('public', 'clinical_notes', 'sections', 'notes have sections');
select ok(has_column_privilege('authenticated', 'public.clinical_notes', 'sections', 'update'), 'the author can edit a draft''s sections');
insert into public.clinical_notes (id, patient_id, author_id, title, body) values ('f9000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Test', 'Test');
select throws_ok($$ update public.clinical_notes set sections = '[1,2]'::jsonb where id = 'f9000000-0000-4000-8000-000000000001' $$, '23514', null, 'sections are an object');
select ok(not has_function_privilege('authenticated', 'public.chat_push_recipients(uuid, uuid)', 'execute'), 'nobody signed in asks who hears a team message');
select ok(has_function_privilege('authenticated', 'public.text_names_patient(text)', 'execute'), 'the team can check a question for patient names');

select ok(not has_function_privilege('authenticated', 'public.ghl_admin_summary(uuid)', 'execute'), 'nobody signed in reads the admin summary');
select ok(has_function_privilege('service_role', 'public.ghl_admin_summary(uuid)', 'execute'), 'the server does');
select ok(not has_function_privilege('authenticated', 'public.save_ghl_admin_note(uuid, text, text)', 'execute'), 'nobody signed in saves a note id');
select ok(not has_function_privilege('authenticated', 'public.environment_alert_recipients(text)', 'execute'), 'nobody signed in lists alert recipients');
select is((select (public.ghl_admin_summary('d0000000-0000-4000-8000-000000000001') ? 'orders')), true, 'the summary has its parts');
select ok(not (public.ghl_admin_summary('d0000000-0000-4000-8000-000000000001')::text ~* 'ferritin|diagnos|result'), 'and no clinical detail');

select * from finish();
rollback;
