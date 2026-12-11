begin;
select plan(12);

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.lab_feed_messages'::regclass), 'lab feed messages: RLS enabled and forced');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.marker_lab_codes'::regclass), 'lab codes: RLS enabled and forced');
select ok(not has_table_privilege('anon', 'public.lab_feed_messages', 'SELECT'), 'anon cannot read lab feed messages');
select ok(not has_table_privilege('authenticated', 'public.lab_feed_messages', 'INSERT'), 'nobody signed in writes lab feed messages directly');
select ok(not has_table_privilege('authenticated', 'public.lab_feed_messages', 'UPDATE'), 'nobody signed in changes lab feed messages directly');
select ok(not has_table_privilege('authenticated', 'public.lab_feed_messages', 'DELETE'), 'lab feed messages are never deleted');
select ok(not has_function_privilege('authenticated', 'public.receive_lab_feed(text, text, text, text, text, text, date, date, jsonb, text)', 'EXECUTE'), 'only the service role files feed messages');
select ok(has_function_privilege('service_role', 'public.receive_lab_feed(text, text, text, text, text, text, date, date, jsonb, text)', 'EXECUTE'), 'the service role files feed messages');
select ok(not has_function_privilege('authenticated', 'private.import_lab_feed(uuid, uuid, uuid)', 'EXECUTE'), 'the import step is not callable directly');
select ok(has_function_privilege('authenticated', 'public.match_lab_feed(uuid, uuid)', 'EXECUTE'), 'staff can ask to match (the function checks role and scope)');
select ok(not has_function_privilege('anon', 'public.match_lab_feed(uuid, uuid)', 'EXECUTE'), 'anon cannot match');
select is((select count(*)::int from pg_policies where tablename = 'marker_lab_codes' and cmd = 'ALL'), 0, 'no FOR ALL policy on lab codes');

select * from finish();
rollback;
