-- Push subscriptions: each person sees and removes only their own devices; staff only.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.push_subscriptions'::regclass), 'row-level security is on and forced');
select ok(not has_table_privilege('anon', 'public.push_subscriptions', 'select'), 'nobody signed out reads devices');
select ok(not has_column_privilege('authenticated', 'public.push_subscriptions', 'user_id', 'insert'), 'nobody adds a device for someone else');

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.push_subscriptions (endpoint) values ('https://fcm.googleapis.com/fcm/send/test-doctor') $$, 'a doctor adds their device');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.push_subscriptions), 0, 'a PA does not see the doctor''s device');
select results_eq($$ with gone as (delete from public.push_subscriptions returning 1) select count(*)::int from gone $$, $$ values (0) $$, 'nor remove it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ insert into public.push_subscriptions (endpoint) values ('https://fcm.googleapis.com/fcm/send/test-patient') $$, '42501', null, 'a patient does not add a device here');
reset role;

select * from finish();
rollback;
