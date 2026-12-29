-- The assistant filling the boxes of a note: who may log the use (Dr Schoeman's review, 29 December 2026).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

-- A doctor logs the use, and it is written to the audit log without the text.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.log_ai_use('fill_note', 'd0000000-0000-4000-8000-000000000002', 'claude-opus-5-5') $$, 'a doctor fills a note with the assistant');
select throws_ok($$ select public.log_ai_use('fill_note', null, 'claude-opus-5-5') $$, '22023', null, 'filling a note needs a patient');
select throws_ok($$ select public.log_ai_use('fill_everything', 'd0000000-0000-4000-8000-000000000002', 'claude-opus-5-5') $$, '22023', null, 'an unknown use is refused');
reset role;
select is((select count(*)::int from public.audit_log where action = 'asked_assistant' and metadata ->> 'kind' = 'fill_note'), 1, 'the use is in the audit log');
select is((select count(*)::int from public.audit_log where action = 'asked_assistant' and metadata ->> 'kind' = 'fill_note' and metadata ? 'text'), 0, 'and holds no text');

-- A PA and a patient cannot.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ select public.log_ai_use('fill_note', 'd0000000-0000-4000-8000-000000000002', 'claude-opus-5-5') $$, '42501', null, 'a PA cannot');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.log_ai_use('fill_note', 'd0000000-0000-4000-8000-000000000001', 'claude-opus-5-5') $$, '42501', null, 'a patient cannot');
reset role;

select * from finish();
rollback;
