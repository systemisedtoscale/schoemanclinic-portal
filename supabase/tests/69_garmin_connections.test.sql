-- Garmin links: Garmin's id for the person is kept on the link, one record per Garmin account, figures
-- are matched only for a patient who still agrees, a withdrawal removes the link, and none of it is open
-- to signed-in people.
-- Ids from supabase/seed.sql: Eleanor (patient) a..11 / d..01; Thomas a..12 / d..02.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
end;
$$;

insert into public.consents (patient_id, consent_type, version, granted) values
  ('d0000000-0000-4000-8000-000000000001', 'wearables', '2026-12-18', true),
  ('d0000000-0000-4000-8000-000000000002', 'wearables', '2026-12-18', true);

-- 1. Linking and Garmin's id ----------------------------------------------------------------------

select pg_temp.service();
select lives_ok($$ select public.save_wearable_connection('d0000000-0000-4000-8000-000000000001', 'garmin', 'a0000000-0000-4000-8000-000000000011', 'enc-a', 'enc-r', now() + interval '1 day', 'garmin') $$, 'the patient links Garmin');
select lives_ok($$ select public.set_wearable_external_user((select id from public.wearable_connections where patient_id = 'd0000000-0000-4000-8000-000000000001' and provider = 'garmin'), 'garmin-user-1') $$, 'Garmin''s id is kept on the link');
select lives_ok($$ select public.save_wearable_connection('d0000000-0000-4000-8000-000000000002', 'garmin', 'a0000000-0000-4000-8000-000000000012', 'enc-a', 'enc-r', now() + interval '1 day', 'garmin') $$, 'another patient links their own Garmin');
select throws_ok($$ select public.set_wearable_external_user((select id from public.wearable_connections where patient_id = 'd0000000-0000-4000-8000-000000000002' and provider = 'garmin'), 'garmin-user-1') $$, '23505', null, 'but not the same Garmin account as another record');
select throws_ok($$ select public.set_wearable_external_user((select id from public.wearable_connections where patient_id = 'd0000000-0000-4000-8000-000000000002' and provider = 'garmin'), '') $$, '22023', null, 'an empty id is refused');
select lives_ok($$ select public.remove_wearable_connection((select id from public.wearable_connections where patient_id = 'd0000000-0000-4000-8000-000000000002' and provider = 'garmin')) $$, 'an unfinished link can be undone');
reset role;
select is((select count(*)::int from public.wearable_connections where patient_id = 'd0000000-0000-4000-8000-000000000002' and provider = 'garmin'), 0, 'and it is gone');

-- 2. Matching figures Garmin sends -----------------------------------------------------------------

select pg_temp.service();
select is((select patient_id from public.wearable_link_for_external('garmin', 'garmin-user-1')), 'd0000000-0000-4000-8000-000000000001'::uuid, 'Garmin''s id finds the patient');
select is((select count(*)::int from public.wearable_link_for_external('garmin', 'someone-else')), 0, 'an unknown id finds nobody');
select is((select count(*)::int from public.wearable_link_for_external('oura', 'garmin-user-1')), 0, 'and the id belongs to Garmin only');
select is(public.upsert_wearable_readings('d0000000-0000-4000-8000-000000000001', 'garmin', '[{"metric":"steps","value":9000,"measured_on":"2026-12-17"}]'::jsonb), 1, 'Garmin figures are stored');
reset role;
select is((select device from public.wearable_readings where patient_id = 'd0000000-0000-4000-8000-000000000001' and source = 'garmin' and measured_on = '2026-12-17'), 'Garmin', 'labelled as Garmin');

insert into public.consents (patient_id, consent_type, version, granted, changed_at) values ('d0000000-0000-4000-8000-000000000001', 'wearables', '2026-12-18', false, now() + interval '1 second');
select pg_temp.service();
select is((select count(*)::int from public.wearable_link_for_external('garmin', 'garmin-user-1')), 0, 'once consent is withdrawn, figures find nobody');
reset role;
insert into public.consents (patient_id, consent_type, version, granted, changed_at) values ('d0000000-0000-4000-8000-000000000001', 'wearables', '2026-12-18', true, now() + interval '2 seconds');

-- 3. Withdrawal on Garmin's side ------------------------------------------------------------------

select pg_temp.service();
select is(public.drop_wearable_for_external('garmin', 'garmin-user-1'), 1, 'a deregistration removes the link');
select is(public.drop_wearable_for_external('garmin', 'garmin-user-1'), 0, 'and a repeat changes nothing');
reset role;
select is((select count(*)::int from public.wearable_readings where patient_id = 'd0000000-0000-4000-8000-000000000001' and source = 'garmin'), 1, 'the readings stay on the record');

-- 4. Server code only ----------------------------------------------------------------------------

select ok(not has_function_privilege('authenticated', 'public.set_wearable_external_user(uuid, text)', 'execute'), 'a signed-in person cannot set Garmin''s id');
select ok(not has_function_privilege('authenticated', 'public.wearable_link_for_external(public.wearable_provider, text)', 'execute'), 'nor look a person up by it');
select ok(not has_function_privilege('authenticated', 'public.drop_wearable_for_external(public.wearable_provider, text)', 'execute'), 'nor remove links by it');
select ok(not has_function_privilege('authenticated', 'public.remove_wearable_connection(uuid)', 'execute'), 'nor remove a link directly');
select ok(not has_function_privilege('anon', 'public.wearable_link_for_external(public.wearable_provider, text)', 'execute'), 'anon gets nothing');
select ok(not has_column_privilege('authenticated', 'public.wearable_connections', 'external_user_id', 'select'), 'Garmin''s id is not readable by signed-in people');

select * from finish();
rollback;
