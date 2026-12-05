-- The nightly look at what is new: record flags, overnight reviews, the weekly digest and research snapshots.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.record_flags'::regclass), 'row-level security is on and forced on flags');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.note_digests'::regclass), 'and on digests');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.research_snapshots'::regclass), 'and on research snapshots');
select ok(not has_table_privilege('authenticated', 'public.record_flags', 'insert'), 'flags are written only by the nightly job');
select ok(not has_table_privilege('authenticated', 'public.record_flags', 'update'), 'and changed only through the function');
select ok(not has_table_privilege('authenticated', 'public.record_flags', 'delete'), 'and never deleted');
select ok(not has_table_privilege('authenticated', 'public.note_digests', 'insert'), 'digests are written only by the nightly job');
select ok(not has_table_privilege('authenticated', 'public.research_snapshots', 'insert'), 'and research figures');
select ok(not has_function_privilege('authenticated', 'public.save_rule_flags(uuid, jsonb)', 'execute'), 'nobody signed in saves flags');
select ok(not has_function_privilege('authenticated', 'public.save_overnight_review(uuid, text, jsonb)', 'execute'), 'or an overnight review');
select ok(not has_function_privilege('authenticated', 'public.take_research_snapshot()', 'execute'), 'or a research snapshot');
select ok(not has_function_privilege('authenticated', 'public.save_ai_batch(text, text, text, date, integer, jsonb)', 'execute'), 'or a batch');
select ok(not has_function_privilege('anon', 'public.set_record_flag_status(uuid, text)', 'execute'), 'nobody signed out marks a flag');
select ok(has_function_privilege('service_role', 'public.save_rule_flags(uuid, jsonb)', 'execute'), 'the nightly job saves flags');

-- The nightly job saves flags for a patient, under its own name in the activity log.
select lives_ok($$ select public.save_rule_flags('d0000000-0000-4000-8000-000000000002', jsonb_build_array(
  jsonb_build_object('marker_id', (select id from public.markers order by name limit 1), 'rule', 'drifting', 'text', 'Ferritin: falling over 4 results'),
  jsonb_build_object('marker_id', (select id from public.markers order by name offset 1 limit 1), 'rule', 'near_edge', 'text', 'TSH: close to the upper limit'))) $$, 'the job saves flags');
select is((select count(*)::int from public.record_flags where patient_id = 'd0000000-0000-4000-8000-000000000002' and cleared_at is null), 2, 'two open flags');
select ok(exists (select 1 from public.audit_log where entity = 'record_flags'), 'written to the activity log');

-- The next night only one is still found: the other clears.
select lives_ok($$ select public.save_rule_flags('d0000000-0000-4000-8000-000000000002', jsonb_build_array(
  jsonb_build_object('marker_id', (select id from public.markers order by name limit 1), 'rule', 'drifting', 'text', 'Ferritin: falling over 5 results'))) $$, 'the job saves the next night');
select is((select count(*)::int from public.record_flags where patient_id = 'd0000000-0000-4000-8000-000000000002' and cleared_at is null), 1, 'one stays open');
select is((select text from public.record_flags where patient_id = 'd0000000-0000-4000-8000-000000000002' and rule = 'drifting'), 'Ferritin: falling over 5 results', 'with its words brought up to date');

-- A nurse marks it; a PA neither reads nor marks it; the patient sees nothing.
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select lives_ok($$ select public.set_record_flag_status((select id from public.record_flags where rule = 'drifting' and patient_id = 'd0000000-0000-4000-8000-000000000002'), 'acting') $$, 'a nurse marks a flag');
select throws_ok($$ select public.set_record_flag_status((select id from public.record_flags where rule = 'drifting' and patient_id = 'd0000000-0000-4000-8000-000000000002'), 'done') $$, '22023', null, 'only known statuses');
reset role;
select is((select status from public.record_flags where rule = 'drifting' and patient_id = 'd0000000-0000-4000-8000-000000000002'), 'acting', 'the status is kept');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.record_flags), 0, 'a PA does not read flags');
select throws_ok($$ select public.set_record_flag_status((select id from public.record_flags where rule = 'drifting' and patient_id = 'd0000000-0000-4000-8000-000000000002' limit 1), 'seen') $$, '42501', null, 'nor mark one');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000012');
select is((select count(*)::int from public.record_flags), 0, 'the patient reads no flags');
reset role;

-- A flag that cleared and comes back is new again.
select lives_ok($$ select public.save_rule_flags('d0000000-0000-4000-8000-000000000002', '[]') $$, 'every flag clears');
select lives_ok($$ select public.save_rule_flags('d0000000-0000-4000-8000-000000000002', jsonb_build_array(
  jsonb_build_object('marker_id', (select id from public.markers order by name limit 1), 'rule', 'drifting', 'text', 'Ferritin: falling again'))) $$, 'and one comes back');
select is((select status from public.record_flags where rule = 'drifting' and patient_id = 'd0000000-0000-4000-8000-000000000002'), 'new', 'it is new again');

-- An overnight review, with its flag for doctors only.
select lives_ok($$ select public.save_overnight_review('d0000000-0000-4000-8000-000000000002', 'claude-opus-5-5',
  '[{"kind": "pattern", "title": "Fictional", "detail": "Fictional.", "sources": []}]') $$, 'the job saves an overnight review');
select is((select source from public.record_reviews where patient_id = 'd0000000-0000-4000-8000-000000000002' and requested_by is null), 'overnight', 'marked as overnight');
select is((select count(*)::int from public.record_flags where rule = 'review' and patient_id = 'd0000000-0000-4000-8000-000000000002'), 1, 'with a flag on the record');
select throws_ok($$ insert into public.record_reviews (patient_id, requested_by, source, model, items) values ('d0000000-0000-4000-8000-000000000002', null, 'doctor', 'x', '[]') $$, '23514', null, 'a doctor''s review names the doctor');
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.record_flags where rule = 'review'), 0, 'a nurse does not see review flags');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.record_flags where rule = 'review'), 1, 'a doctor does');
reset role;

-- The digest is for doctors; research figures for doctors and admins.
select lives_ok($$ select public.save_note_digest('2026-11-30', 12, 'claude-opus-5-5', '[{"theme": "Fictional", "detail": "Fictional.", "how_often": "in 3 of 12 notes"}]') $$, 'the job saves a digest');
select lives_ok($$ select public.take_research_snapshot() $$, 'and takes the research snapshot');
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.note_digests), 1, 'a doctor reads the digest');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.note_digests), 0, 'a PA does not');
select is((select count(*)::int from public.research_snapshots), 0, 'nor research figures');
select is((select count(*)::int from public.review_feedback_summary()), 0, 'nor the feedback summary');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000012');
select is((select count(*)::int from public.note_digests), 0, 'the patient reads no digest');
reset role;

select * from finish();
rollback;
