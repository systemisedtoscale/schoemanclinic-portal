-- Orders sent to pharmacies and suppliers: the team records them, the patient side reads its own.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.supply_orders'::regclass), 'row-level security is on and forced on orders');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.suppliers'::regclass), 'and on suppliers');
select ok(not has_table_privilege('anon', 'public.supply_orders', 'select'), 'nobody signed out reads orders');
select ok(not has_table_privilege('authenticated', 'public.supply_orders', 'delete'), 'nobody deletes an order');
select ok(not has_column_privilege('authenticated', 'public.supply_orders', 'created_by', 'insert'), 'nobody names someone else as the author');
select is((select count(*)::int from public.suppliers), 7, 'the seven suppliers are listed');

-- A PA records an order for Eleanor.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ insert into public.supply_orders (patient_id, supplier, kind, items) values ('d0000000-0000-4000-8000-000000000001', 'Natural Dispensary', 'supplement', 'Vitamin D3 and K2') $$, 'a PA records an order sent');
select lives_ok($$ update public.supply_orders set status = 'dispatched', tracking = 'RM123' where patient_id = 'd0000000-0000-4000-8000-000000000001' $$, 'and moves it on');
reset role;

-- Eleanor reads it; Thomas does not, and neither adds one.
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select status from public.supply_orders where patient_id = 'd0000000-0000-4000-8000-000000000001'), 'dispatched', 'the patient sees where it is');
select throws_ok($$ insert into public.supply_orders (patient_id, supplier, kind, items) values ('d0000000-0000-4000-8000-000000000001', 'Amrita', 'supplement', 'x') $$, '42501', null, 'a patient cannot add an order');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000012');
select is((select count(*)::int from public.supply_orders where patient_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'another patient sees nothing');
reset role;

-- An archived order leaves the patient's view.
update public.supply_orders set archived_at = now() where patient_id = 'd0000000-0000-4000-8000-000000000001';
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.supply_orders), 0, 'an archived order is hidden from the patient');
reset role;

-- More refusals: signed out, nurses, non-admins on the supplier list, and a request from another patient.
select ok(not has_table_privilege('anon', 'public.suppliers', 'select'), 'nobody signed out reads suppliers');
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select throws_ok($$ insert into public.supply_orders (patient_id, supplier, kind, items) values ('d0000000-0000-4000-8000-000000000001', 'Amrita', 'supplement', 'x') $$, '42501', null, 'a nurse does not record orders');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select results_eq($$ with changed as (update public.suppliers set active = false returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'a PA does not change the supplier list');
select throws_ok($$ insert into public.supply_orders (patient_id, supplier, kind, items, repeat_request_id) values ('d0000000-0000-4000-8000-000000000002', 'Zen Pharmacy', 'prescription', 'x', 'e1000000-0000-4000-8000-000000000001') $$, '42501', null, 'an order cannot point at another patient''s request');
reset role;

-- Opening the admin overview is logged, and only admins and PAs may.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.log_admin_overview_view() $$, 'a PA opening the overview is logged');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.log_admin_overview_view() $$, '42501', null, 'a patient cannot');
reset role;

select * from finish();
rollback;
