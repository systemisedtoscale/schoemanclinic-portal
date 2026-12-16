begin;
select plan(11);

select ok(not has_table_privilege('authenticated', 'private.lab_feed_failures', 'SELECT'), 'nobody signed in reads failed files');
select ok(not has_table_privilege('service_role', 'private.lab_feed_failures', 'SELECT'), 'the server reads them only through the functions');
select ok(not has_function_privilege('authenticated', 'public.note_lab_feed_failure(text)', 'EXECUTE'), 'nobody signed in notes a failure');
select ok(not has_function_privilege('authenticated', 'public.clear_lab_feed_failure(text)', 'EXECUTE'), 'nobody signed in clears a failure');
select ok(not has_function_privilege('anon', 'public.lab_feed_failures_among(text[])', 'EXECUTE'), 'anon cannot ask about failures');

set local role service_role;
select is(public.note_lab_feed_failure(repeat('a', 64)), true, 'the first failure of a file is to be announced');
select is(public.note_lab_feed_failure(repeat('a', 64)), true, 'still to be announced while no alert has been saved');
select public.mark_lab_feed_failures_announced(array[repeat('a', 64)]);
select is(public.note_lab_feed_failure(repeat('a', 64)), false, 'not repeated within a day of an alert');
select is((select count(*)::int from public.lab_feed_failures_among(array[repeat('a', 64), repeat('b', 64)])), 1, 'only the failed file is returned');
select public.clear_lab_feed_failure(repeat('a', 64));
select is((select count(*)::int from public.lab_feed_failures_among(array[repeat('a', 64)])), 0, 'a filed file is forgotten');
select throws_ok($$ select public.note_lab_feed_failure('ORDER123.hl7') $$, '23514', null, 'a file name itself cannot be stored');

select * from finish();
rollback;
