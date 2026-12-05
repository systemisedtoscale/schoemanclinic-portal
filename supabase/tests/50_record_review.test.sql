-- Reviewing a whole record: saved reviews and each doctor's feedback on them.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.record_reviews'::regclass), 'row-level security is on and forced on reviews');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.record_review_feedback'::regclass), 'and on feedback');
select ok(not has_table_privilege('anon', 'public.record_reviews', 'select'), 'nobody signed out reads reviews');
select ok(not has_table_privilege('authenticated', 'public.record_reviews', 'delete'), 'reviews are never deleted');
select ok(not has_table_privilege('authenticated', 'public.record_review_feedback', 'delete'), 'feedback is never deleted');
select ok(not has_table_privilege('authenticated', 'public.record_reviews', 'insert'), 'reviews are saved only through the function');
select ok(not has_table_privilege('authenticated', 'public.record_reviews', 'update'), 'a review is never changed');
select ok(not has_table_privilege('anon', 'public.record_review_feedback', 'select'), 'nobody signed out reads feedback');
select ok(not has_function_privilege('anon', 'public.save_record_review(uuid, text, jsonb)', 'execute'), 'nobody signed out saves a review');
select ok(not has_column_privilege('authenticated', 'public.record_review_feedback', 'staff_id', 'update'), 'feedback cannot be moved to another doctor');

-- A doctor logs the use and saves a review.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.log_ai_use('review_record', 'd0000000-0000-4000-8000-000000000002', 'claude-opus-5-5') $$, 'a doctor reviews a record');
select lives_ok($$
  select public.save_record_review('d0000000-0000-4000-8000-000000000002', 'claude-opus-5-5',
    '[{"kind": "pattern", "title": "Ferritin falling", "detail": "Fictional.", "sources": []}, {"kind": "gap", "title": "No thyroid antibodies", "detail": "Fictional.", "sources": []}]')
$$, 'and saves it');
select throws_ok($$ select public.save_record_review('d0000000-0000-4000-8000-000000000002', 'claude-opus-5-5', '{"not": "a list"}') $$, '23514', null, 'the points are a list');
select throws_ok($$ select public.save_record_review('d0000000-0000-4000-8000-000000000001', 'claude-opus-5-5', '[]') $$, '42501', null, 'only for the record whose review was logged');
select throws_ok($$ insert into public.record_reviews (patient_id, requested_by, model, items) values ('d0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'x', '[]') $$, '42501', null, 'not written straight into the table');
reset role;
-- A fixed id for the rest of the test.
set local session_replication_role = replica;
update public.record_reviews set id = 'e5000000-0000-4000-8000-000000000001' where patient_id = 'd0000000-0000-4000-8000-000000000002';
set local session_replication_role = origin;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$
  insert into public.record_review_feedback (review_id, item_no, verdict, staff_id)
  values ('e5000000-0000-4000-8000-000000000001', 0, 'useful', 'b0000000-0000-4000-8000-000000000001')
$$, 'the doctor marks a point useful');
select lives_ok($$
  update public.record_review_feedback set verdict = 'not_relevant'
  where review_id = 'e5000000-0000-4000-8000-000000000001' and item_no = 0
$$, 'and changes their mind');
select throws_ok($$
  insert into public.record_review_feedback (review_id, item_no, verdict, staff_id)
  values ('e5000000-0000-4000-8000-000000000001', 5, 'useful', 'b0000000-0000-4000-8000-000000000001')
$$, '42501', null, 'only on a point the review has');
select throws_ok($$
  insert into public.record_review_feedback (review_id, item_no, verdict, staff_id)
  values ('e5000000-0000-4000-8000-000000000001', 1, 'maybe', 'b0000000-0000-4000-8000-000000000001')
$$, '23514', null, 'only useful or not relevant');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'asked_assistant' and metadata ->> 'kind' = 'review_record'), 'the review is in the audit log');
select is((select requested_by from public.record_reviews where patient_id = 'd0000000-0000-4000-8000-000000000002'), 'b0000000-0000-4000-8000-000000000001'::uuid, 'the review is in the doctor''s name');

-- Another doctor reads the review but cannot speak for the first.
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.record_reviews where id = 'e5000000-0000-4000-8000-000000000001'), 1, 'another doctor reads the review');
select throws_ok($$
  insert into public.record_review_feedback (review_id, item_no, verdict, staff_id)
  values ('e5000000-0000-4000-8000-000000000001', 1, 'useful', 'b0000000-0000-4000-8000-000000000001')
$$, '42501', null, 'feedback is in one''s own name');
select is_empty($$
  update public.record_review_feedback set verdict = 'useful' where review_id = 'e5000000-0000-4000-8000-000000000001' returning 1
$$, 'nor changes another doctor''s feedback');
reset role;

-- A nurse, a PA and the patient see nothing and cannot ask.
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select throws_ok($$ select public.log_ai_use('review_record', 'd0000000-0000-4000-8000-000000000002', 'claude-opus-5-5') $$, '42501', null, 'a nurse cannot review a whole record');
select is((select count(*)::int from public.record_reviews), 0, 'a nurse reads no reviews');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ select public.log_ai_use('review_record', 'd0000000-0000-4000-8000-000000000002', 'claude-opus-5-5') $$, '42501', null, 'nor a PA');
select is((select count(*)::int from public.record_reviews), 0, 'a PA reads no reviews');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000012');
select is((select count(*)::int from public.record_reviews), 0, 'the patient reads no reviews');
select is((select count(*)::int from public.record_review_feedback), 0, 'nor feedback');
reset role;

-- A longevity coach and an admin neither save nor read reviews.
select pg_temp.become('a0000000-0000-4000-8000-000000000005');
select throws_ok($$ select public.save_record_review('d0000000-0000-4000-8000-000000000002', 'claude-opus-5-5', '[]') $$, '42501', null, 'a longevity coach cannot save a review');
select is((select count(*)::int from public.record_reviews), 0, 'nor read one');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select throws_ok($$ select public.save_record_review('d0000000-0000-4000-8000-000000000002', 'claude-opus-5-5', '[]') $$, '42501', null, 'an admin cannot save a review');
select is((select count(*)::int from public.record_reviews), 0, 'nor read one');
reset role;
select is((select verdict from public.record_review_feedback where review_id = 'e5000000-0000-4000-8000-000000000001' and item_no = 0), 'not_relevant', 'the first doctor''s verdict is unchanged');

-- A review logged more than ten minutes ago cannot be saved now.
set local session_replication_role = replica;
update public.audit_log set created_at = now() - interval '11 minutes' where metadata ->> 'kind' = 'review_record';
set local session_replication_role = origin;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.save_record_review('d0000000-0000-4000-8000-000000000002', 'claude-opus-5-5', '[]') $$, '42501', null, 'not long after the review was logged');
reset role;

select * from finish();
rollback;
