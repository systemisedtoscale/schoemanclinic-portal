-- A feed report that is not final is released only after a doctor confirms. Ids from supabase/seed.sql.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create schema t;
create function t.run(_user uuid, _sql text) returns int language plpgsql as $$
declare affected int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute _sql;
  get diagnostics affected = row_count;
  reset role;
  return affected;
end;
$$;
create function t.n(_user uuid, _sql text) returns int language plpgsql as $$
declare result int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute format('select count(*) from (%s) q', _sql) into result;
  reset role;
  return result;
end;
$$;
grant usage on schema t to authenticated;
grant execute on all functions in schema t to authenticated;

\set report '14000000-0000-4000-8000-000000000011'
\set doctor 'a0000000-0000-4000-8000-000000000001'
\set pa 'a0000000-0000-4000-8000-000000000003'
\set amira 'a0000000-0000-4000-8000-000000000013'

-- The report came from the feed, marked not final.
insert into public.lab_feed_messages (id, provider, message_id, order_number, patient_id, lab_report_id, tests, status, hold_reason, received_at)
select 'f0000000-0000-4000-8000-000000000001', 'tdl', 'T65-1', 'T65ORDER', r.patient_id, r.id, '[]', 'imported', 'Not final: preliminary or corrected results', now() - interval '2 hours'
from public.lab_reports r where r.id = :'report';
update public.lab_reports set feed_message_id = 'f0000000-0000-4000-8000-000000000001' where id = :'report';

select is(t.n(:'doctor', format('select * from public.report_feed_warnings(%L) where not checked', :'report')), 1, 'the doctor is warned');
select is(t.n(:'amira', format('select * from public.report_feed_warnings(%L)', :'report')), 0, 'the patient is told nothing');
select throws_ok(
  format($q$select t.run(%L, %L)$q$, :'doctor', format('select public.release_report(%L, null, %L)', :'report', 'no_action')),
  '22023', null, 'not released without a confirmation');
select is((select count(*)::int from public.lab_report_signoffs where report_id = :'report'), 0, 'and nothing was half done');
select throws_ok(
  format($q$select t.run(%L, %L)$q$, :'pa', format('select public.confirm_feed_report(%L)', :'report')),
  '42501', null, 'a PA cannot confirm');
select is(t.run(:'doctor', format('select public.confirm_feed_report(%L)', :'report')), 1, 'a doctor confirms');
select is(t.n(:'doctor', format('select * from public.report_feed_warnings(%L) where checked', :'report')), 1, 'the warning stays, as checked');

-- The lab writes again after the confirmation: it is asked for again.
insert into public.lab_feed_messages (provider, message_id, order_number, tests, received_at)
values ('tdl', 'T65-2', 't65-order', '[]', now() + interval '1 minute');
select is(t.n(:'doctor', format('select * from public.report_feed_warnings(%L) where not checked', :'report')), 1, 'a later message, still waiting for a PA, is flagged');
select throws_ok(
  format($q$select t.run(%L, %L)$q$, :'doctor', format('select public.release_report(%L, null, %L)', :'report', 'no_action')),
  '22023', null, 'so release is held again');
update public.lab_feed_messages set status = 'rejected' where message_id = 'T65-2';
select is(t.run(:'doctor', format('select public.release_report(%L, null, %L)', :'report', 'no_action')), 1, 'once it is turned away, the checked report is released');

select * from finish();
rollback;
