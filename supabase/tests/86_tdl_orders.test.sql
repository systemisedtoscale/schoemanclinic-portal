-- Blood test orders sent to TDL. Ids from supabase/seed.sql: Gina (doctor) a..01, Priya (PA) a..03, admin a..06,
-- nurse a..07, Eleanor (patient) a..11 / d..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
create function pg_temp.become_server() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('app.system_actor', '', true);
  set local role service_role;
end;
$$;

insert into public.patient_profiles (id, clinic_ref, first_name, last_name, date_of_birth, sex) values
  ('d8600000-0000-4000-8000-000000000002', 'TEST-86B', 'Test', 'Other', '1980-01-01', 'F');
insert into public.lab_partners (id, name, results_channel, api_enabled) values
  ('e8600000-0000-4000-8000-000000000001', 'TDL test', 'upload', false),
  ('e8600000-0000-4000-8000-000000000002', 'Another laboratory', 'upload', false);
insert into public.lab_panels (id, lab_partner_id, code, name, price_pence, tubes, send_to_tdl) values
  ('f8600000-0000-4000-8000-000000000001', 'e8600000-0000-4000-8000-000000000001', 'T86-1', 'For TDL', 100, '1 gold', true),
  ('f8600000-0000-4000-8000-000000000002', 'e8600000-0000-4000-8000-000000000001', 'T86-2', 'Not marked', 100, null, false),
  ('f8600000-0000-4000-8000-000000000003', 'e8600000-0000-4000-8000-000000000002', 'T86-3', 'Another lab', 100, null, true);
insert into public.lab_orders (id, order_ref, patient_id, panel_id, lab_partner_id, ordered_by, price_pence, status, barcode, paid_at, route)
select v.id::uuid, v.ref, v.patient::uuid, v.panel::uuid, v.partner::uuid, (select id from public.staff_profiles where user_id = 'a0000000-0000-4000-8000-000000000001'), 100, v.status::public.order_status, v.barcode, v.paid, case when v.ref = 'T86-K' then 'tdl_kit' else 'tdl_site' end::public.order_route
from (values
  ('b8600000-0000-4000-8000-000000000001', 'T86-A', 'd0000000-0000-4000-8000-000000000001', 'f8600000-0000-4000-8000-000000000001', 'e8600000-0000-4000-8000-000000000001', 'paid', 'SCH-8600001', now()),
  ('b8600000-0000-4000-8000-000000000002', 'T86-B', 'd0000000-0000-4000-8000-000000000001', 'f8600000-0000-4000-8000-000000000001', 'e8600000-0000-4000-8000-000000000001', 'sent_to_patient', null, null),
  ('b8600000-0000-4000-8000-000000000003', 'T86-C', 'd0000000-0000-4000-8000-000000000001', 'f8600000-0000-4000-8000-000000000002', 'e8600000-0000-4000-8000-000000000001', 'paid', 'SCH-8600003', now()),
  ('b8600000-0000-4000-8000-000000000004', 'T86-D', 'd0000000-0000-4000-8000-000000000001', 'f8600000-0000-4000-8000-000000000003', 'e8600000-0000-4000-8000-000000000002', 'paid', 'SCH-8600004', now()),
  ('b8600000-0000-4000-8000-000000000005', 'T86-E', 'd8600000-0000-4000-8000-000000000002', 'f8600000-0000-4000-8000-000000000001', 'e8600000-0000-4000-8000-000000000001', 'paid', 'SCH-8600005', now() - interval '9 days'),
  ('b8600000-0000-4000-8000-000000000006', 'T86-K', 'd0000000-0000-4000-8000-000000000001', 'f8600000-0000-4000-8000-000000000001', 'e8600000-0000-4000-8000-000000000001', 'paid', 'SCH-8600006', now())
) v(id, ref, patient, panel, partner, status, barcode, paid);
update public.lab_orders set clinical_notes = 'For the team only' where id in ('b8600000-0000-4000-8000-000000000001', 'b8600000-0000-4000-8000-000000000005');

select ok(not has_table_privilege('authenticated', 'public.tdl_order_messages', 'insert'), 'nobody writes by hand what was sent');
select ok(not has_table_privilege('authenticated', 'public.tdl_order_messages', 'update'), 'or changes it');
select ok(not has_table_privilege('anon', 'public.tdl_order_messages', 'select'), 'nobody signed out reads it');
select ok(not has_table_privilege('service_role', 'public.tdl_order_messages', 'update') and not has_column_privilege('service_role', 'public.tdl_order_messages', 'reason', 'select'), 'the server goes through its functions');
select ok(not has_function_privilege('authenticated', 'public.claim_tdl_order(uuid)', 'execute'), 'only the server takes an order to send');
select ok(not has_function_privilege('authenticated', 'private.finish_tdl_order(uuid, text)', 'execute'), 'or records the outcome');
select ok(not has_function_privilege('authenticated', 'private.tdl_request(uuid)', 'execute'), 'the unchecked reader is nobody''s');
select ok(not has_function_privilege('service_role', 'private.tdl_request(uuid)', 'execute'), 'not even the server''s');
select ok(not has_function_privilege('anon', 'public.tdl_request_form(uuid)', 'execute'), 'nobody signed out gets a form');

-- Sending
select pg_temp.become_server();
select results_eq($$ select lab_order_id from public.tdl_orders_to_send() where lab_order_id::text like 'b86%' $$, $$ values ('b8600000-0000-4000-8000-000000000001'::uuid) $$, 'the daily job finds new paid orders for marked panels only');
select results_eq($$ select barcode, panel_code, clinical_notes from public.claim_tdl_order('b8600000-0000-4000-8000-000000000001') $$, $$ values ('SCH-8600001', 'T86-1', 'For the team only') $$, 'a paid order is taken, with its notes for the lab');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000001')), 0, 'once only');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000002')), 0, 'never before payment');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000003')), 0, 'never for a panel not marked');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000004')), 0, 'never for another lab');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000006')) + (select count(*)::int from public.tdl_orders_to_send() where lab_order_id = 'b8600000-0000-4000-8000-000000000006'), 0, 'nor a home kit yet');
select lives_ok($$ select public.finish_tdl_order('b8600000-0000-4000-8000-000000000001', 'upload') $$, 'a failure is recorded');
select is((select count(*)::int from public.tdl_orders_to_send() where lab_order_id = 'b8600000-0000-4000-8000-000000000001'), 1, 'and tried again');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000001')), 1, 'taken again after a failure');
select lives_ok($$ select public.finish_tdl_order('b8600000-0000-4000-8000-000000000001', null) $$, 'then sent');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000001')), 0, 'and never sent again');
select is((select count(*)::int from public.claim_tdl_order('b8600000-0000-4000-8000-000000000005')), 1, 'an older order can be sent by hand');
select public.finish_tdl_order('b8600000-0000-4000-8000-000000000005', 'upload');
reset role;
update public.lab_orders set status = 'sample_taken', sample_taken_at = now() where id = 'b8600000-0000-4000-8000-000000000005';
select pg_temp.become_server();
select is((select count(*)::int from public.tdl_orders_to_send() where lab_order_id = 'b8600000-0000-4000-8000-000000000005'), 1, 'a failed order is still retried once the sample is taken');
reset role;
select results_eq($$ select status, attempts, sent_at is not null from public.tdl_order_messages where lab_order_id = 'b8600000-0000-4000-8000-000000000001' $$, $$ values ('sent', 2, true) $$, 'the outcome is kept');
select ok(exists (select 1 from public.audit_log where entity = 'tdl_order_messages'), 'and audited');

-- The form
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000001')), 1, 'the patient gets their own form');
select is((select clinical_notes from public.tdl_request_form('b8600000-0000-4000-8000-000000000001')), null, 'without the team''s notes');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000003')), 0, 'none for a panel TDL does not know');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000005')), 0, 'never someone else''s');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000002')), 0, 'or one before payment');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000004')), 0, 'or one for another lab');
select is((select count(*)::int from public.tdl_order_messages), 0, 'and does not see what was sent');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000005')), 1, 'a PA prints any patient''s');
select is((select clinical_notes from public.tdl_request_form('b8600000-0000-4000-8000-000000000005')), 'For the team only', 'with the notes');
select is((select count(*)::int from public.tdl_order_messages where lab_order_id = 'b8600000-0000-4000-8000-000000000001'), 1, 'and sees what was sent');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000005')), 0, 'a nurse does not');
reset role;
update public.lab_orders set status = 'cancelled', cancelled_at = now() where id = 'b8600000-0000-4000-8000-000000000001';
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.tdl_request_form('b8600000-0000-4000-8000-000000000001')), 0, 'a cancelled order has no form');
reset role;

select * from finish();
rollback;
