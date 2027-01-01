-- Scheduled check-ins and who referred a patient. Ids from supabase/seed.sql: Gina (doctor) a..01, Priya (PA)
-- a..03, admin a..06, nurse a..07, Eleanor (patient) a..11 / d..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
-- As the daily job calls it: the server's role with nobody signed in.
create function pg_temp.become_server() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('app.system_actor', '', true);
  set local role service_role;
end;
$$;
create temporary table check_in_ids (id uuid);
grant select on check_in_ids to service_role;
insert into public.patient_profiles (id, clinic_ref, first_name, last_name, date_of_birth) values
  ('d8300000-0000-4000-8000-000000000001', 'TEST-83A', 'Test', 'Checked', '1980-01-01'),
  ('d8300000-0000-4000-8000-000000000002', 'TEST-83B', 'Test', 'Referrer', '1980-01-01');

select ok(not has_column_privilege('authenticated', 'public.patient_check_ins', 'written_by', 'insert'), 'nobody writes a check-in as someone else');
select ok(not has_column_privilege('authenticated', 'public.patient_check_ins', 'body', 'update'), 'its words never change');
select ok(not has_column_privilege('authenticated', 'public.patient_check_ins', 'sent', 'update'), 'nobody says by hand that it was sent');
select ok(not has_function_privilege('authenticated', 'public.claim_check_ins(integer)', 'execute'), 'only the server takes them to send');
select ok(not has_function_privilege('authenticated', 'private.finish_check_in(uuid, boolean)', 'execute'), 'or records the outcome');
select ok(not has_table_privilege('service_role', 'public.patient_check_ins', 'select'), 'and it reads no others');

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.patient_check_ins (patient_id, body, send_on) values ('d8300000-0000-4000-8000-000000000001', 'How are you?', private.london_today() + 14) $$, 'a doctor writes one');
select lives_ok($$ insert into public.patient_check_ins (patient_id, body, send_on) values ('d8300000-0000-4000-8000-000000000001', 'Second', private.london_today() + 21) $$, 'and another');
select throws_ok($$ insert into public.patient_check_ins (patient_id, body, send_on) values ('d8300000-0000-4000-8000-000000000001', 'x', private.london_today()) $$, '42501', null, 'never for today');
select throws_ok($$ insert into public.patient_check_ins (patient_id, body, send_on) values ('d8300000-0000-4000-8000-000000000001', 'x', private.london_today() + 191) $$, '42501', null, 'or too far ahead');
select throws_ok($$ insert into public.patient_check_ins (patient_id, body, send_on) values ('d8300000-0000-4000-8000-000000000001', '  ', private.london_today() + 14) $$, '23514', null, 'or empty');
reset role;
select is((select count(*)::int from public.patient_check_ins where written_by = 'a0000000-0000-4000-8000-000000000001' and patient_id = 'd8300000-0000-4000-8000-000000000001'), 2, 'the author is kept');

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.patient_check_ins where patient_id = 'd8300000-0000-4000-8000-000000000001'), 2, 'a PA reads them');
select throws_ok($$ insert into public.patient_check_ins (patient_id, body, send_on) values ('d8300000-0000-4000-8000-000000000001', 'x', private.london_today() + 14) $$, '42501', null, 'but does not write them');
select results_eq($$ with c as (update public.patient_check_ins set cancelled_at = now() returning 1) select count(*)::int from c $$, $$ values (0) $$, 'or cancel them');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.patient_check_ins), 0, 'a patient reads none');
select throws_ok($$ insert into public.patient_check_ins (patient_id, body, send_on) values ('d0000000-0000-4000-8000-000000000001', 'x', private.london_today() + 14) $$, '42501', null, 'and writes none');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select results_eq($$ with c as (update public.patient_check_ins set cancelled_at = now() where body = 'Second' returning 1) select count(*)::int from c $$, $$ values (1) $$, 'a nurse cancels one');
select results_eq($$ with c as (update public.patient_check_ins set cancelled_at = null where body = 'Second' returning 1) select count(*)::int from c $$, $$ values (0) $$, 'for good');
reset role;

select pg_temp.become_server();
select is((select count(*)::int from public.claim_check_ins(20)), 0, 'nothing is due yet');
reset role;
update public.patient_check_ins set send_on = private.london_today() - 15 where patient_id = 'd8300000-0000-4000-8000-000000000001';
select pg_temp.become_server();
select is((select count(*)::int from public.claim_check_ins(20)), 0, 'more than two weeks late, it is not sent');
reset role;
update public.patient_check_ins set send_on = private.london_today() where patient_id = 'd8300000-0000-4000-8000-000000000001';
insert into check_in_ids select id from public.patient_check_ins where body = 'How are you?';
select pg_temp.become_server();
select results_eq($$ select body from public.claim_check_ins(20) $$, $$ values ('How are you?') $$, 'on the day it is taken, and the cancelled one is not');
select is((select count(*)::int from public.claim_check_ins(20)), 0, 'once only');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select results_eq($$ with c as (update public.patient_check_ins set cancelled_at = now() where body = 'How are you?' returning 1) select count(*)::int from c $$, $$ values (0) $$, 'too late to cancel');
reset role;
select pg_temp.become_server();
select lives_ok($$ select public.finish_check_in(id, false) from check_in_ids $$, 'the server records the outcome');
select public.finish_check_in(id, true) from check_in_ids;
reset role;
select is((select sent from public.patient_check_ins where body = 'How are you?'), false, 'the first outcome stands');

-- Referrers -------------------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ insert into public.patient_referrers (patient_id, referred_by_patient_id) values ('d8300000-0000-4000-8000-000000000001', 'd8300000-0000-4000-8000-000000000002') $$, 'a PA records who referred a patient');
select throws_ok($$ insert into public.patient_referrers (patient_id, source) values ('d8300000-0000-4000-8000-000000000001', 'A podcast') $$, '23505', null, 'once each');
select throws_ok($$ insert into public.patient_referrers (patient_id, referred_by_patient_id) values ('d8300000-0000-4000-8000-000000000002', 'd8300000-0000-4000-8000-000000000002') $$, '23514', null, 'nobody refers themselves');
select throws_ok($$ update public.patient_referrers set source = 'A podcast' $$, '23514', null, 'a patient or another source, not both');
select lives_ok($$ update public.patient_referrers set source = 'A podcast', referred_by_patient_id = null where patient_id = 'd8300000-0000-4000-8000-000000000001' $$, 'it can be corrected');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.patient_referrers where patient_id = 'd8300000-0000-4000-8000-000000000001'), 1, 'a nurse reads it');
select throws_ok($$ insert into public.patient_referrers (patient_id, source) values ('d8300000-0000-4000-8000-000000000002', 'x') $$, '42501', null, 'but does not record it');
reset role;
-- Eleanor referred someone: neither of them learns it from here.
insert into public.patient_referrers (patient_id, referred_by_patient_id) values ('d8300000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001');
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.patient_referrers), 0, 'a patient reads none of it');
reset role;

select * from finish();
rollback;
