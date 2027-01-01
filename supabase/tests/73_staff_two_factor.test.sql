-- Two-factor sign-in: a staff password alone opens nothing once an authenticator app is set up.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create schema t;
create function t.count_as(_user uuid, _aal text, _sql text) returns int language plpgsql as $$
declare result int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated', 'aal', _aal)::text, true);
  set local role authenticated;
  execute format('select count(*) from (%s) q', _sql) into result;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return result;
end;
$$;
grant usage on schema t to authenticated;
grant execute on all functions in schema t to authenticated;
create function t.gina() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000001'::uuid $$;
create function t.laura() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000002'::uuid $$;
create function t.eleanor() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000011'::uuid $$;

select cmp_ok(t.count_as(t.gina(), 'aal1', 'select id from public.patient_profiles'), '>', 0, 'a doctor with no app set up still reads patients');

insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
values (gen_random_uuid(), t.gina(), 'Test', 'totp', 'unverified', 'TEST', now(), now());
select cmp_ok(t.count_as(t.gina(), 'aal1', 'select id from public.patient_profiles'), '>', 0, 'an app that was never confirmed changes nothing');

update auth.mfa_factors set status = 'verified' where user_id = t.gina();
select is(t.count_as(t.gina(), 'aal1', 'select id from public.patient_profiles where user_id is distinct from ''a0000000-0000-4000-8000-000000000001'''), 0, 'with an app set up, the password alone reads no patient');
select is(t.count_as(t.gina(), 'aal1', 'select id from public.lab_reports'), 0, 'nor any lab report');
select cmp_ok(t.count_as(t.gina(), 'aal2', 'select id from public.patient_profiles'), '>', 0, 'after the code, the doctor reads patients');
select cmp_ok(t.count_as(t.laura(), 'aal1', 'select id from public.patient_profiles'), '>', 0, 'one person''s app does not affect a colleague');
select is(t.count_as(t.eleanor(), 'aal1', 'select 1 where private.has_role(''patient'')'), 1, 'a patient is unaffected');
select cmp_ok(t.count_as(t.gina(), 'aal2', 'select id from public.lab_reports'), '>', 0, 'and lab reports');
select is(t.count_as(t.gina(), 'aal1', 'select 1 where private.my_staff_id() is not null'), 0, 'the password alone gives no staff identity to write with');
select is(t.count_as(t.gina(), 'aal2', 'select 1 where private.my_staff_id() is not null'), 1, 'the code gives it back');
select ok(private.is_active_staff(t.gina()), 'the service checks another person by name without a code');
select ok(not has_function_privilege('anon', 'private.session_passed_two_factor()', 'execute'), 'anon cannot call the check');

-- Compulsory for everyone.
update private.staff_security set two_factor_required = true;
select is(t.count_as(t.laura(), 'aal1', 'select id from public.lab_reports'), 0, 'when compulsory, someone with no app opens nothing');
select is(t.count_as(t.eleanor(), 'aal1', 'select 1 where private.has_role(''patient'')'), 1, 'and a patient keeps their role');
update private.staff_security set two_factor_required = false;

-- Resetting a lost app.
create function t.reset_as(_user uuid, _target uuid, _aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated', 'aal', _aal)::text, true);
  perform public.record_two_factor_reset(_target);
end;
$$;
create function t.admin() returns uuid language sql immutable as $$ select 'a0000000-0000-4000-8000-000000000006'::uuid $$;
select throws_ok($$ select t.reset_as(t.admin(), t.gina(), 'aal1') $$, '42501', null, 'an admin''s password alone cannot reset a colleague');
select lives_ok($$ select t.reset_as(t.admin(), t.gina()) $$, 'an admin resets a colleague');
select throws_ok($$ select t.reset_as(t.admin(), t.admin()) $$, '42501', null, 'but never themselves');
select throws_ok($$ select t.reset_as(t.admin(), t.eleanor()) $$, '22023', null, 'nor a patient');
select throws_ok($$ select t.reset_as(t.laura(), t.gina()) $$, '42501', null, 'a doctor cannot');
select is((select count(*)::int from public.audit_log where action = 'reset' and entity = 'two_factor' and entity_id = t.gina()), 1, 'the reset is in the activity log');

select * from finish();
rollback;
