-- Payment requests sent as payment links: only the server records the link and marks it paid.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select has_column('public', 'patient_charges', 'payment_link_id', 'a request can hold a payment link');
select ok(not has_function_privilege('authenticated', 'public.attach_charge_link(uuid, text, text)', 'EXECUTE'), 'only the server puts a payment link on a request');
select ok(not has_function_privilege('authenticated', 'public.mark_charge_link_paid(uuid, text, text, integer)', 'EXECUTE'), 'only Stripe''s webhook marks a link paid');

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.create_patient_charge('d0000000-0000-4000-8000-000000000001', null, 'price_linktest', 'Follow-up consultation', 18000) $$, 'a doctor makes a request');
reset role;

set local role service_role;
select lives_ok($$ select public.attach_charge_link((select id from public.patient_charges where stripe_price_id = 'price_linktest'), 'plink_test1', 'https://buy.stripe.com/test_abc') $$, 'the server records the link');
select is((select status from public.patient_charges where stripe_price_id = 'price_linktest'), 'sent', 'the request is sent, with no expiry');
select is((select expires_at from public.patient_charges where stripe_price_id = 'price_linktest'), null, 'and no expiry date');
select is(public.mark_charge_link_paid((select id from public.patient_charges where stripe_price_id = 'price_linktest'), 'plink_other', 'pi_x', 18000), false, 'another link does not pay it');
select throws_ok($$ select public.mark_charge_link_paid((select id from public.patient_charges where stripe_price_id = 'price_linktest'), 'plink_test1', 'pi_x', 100) $$, '22023', null, 'a wrong amount is refused');
select is(public.mark_charge_link_paid((select id from public.patient_charges where stripe_price_id = 'price_linktest'), 'plink_test1', 'pi_x', 18000), true, 'its own link marks it paid');
select is(public.mark_charge_link_paid((select id from public.patient_charges where stripe_price_id = 'price_linktest'), 'plink_test1', 'pi_x', 18000), false, 'once');
reset role;

-- More edges (S-499)
set local role service_role;
select throws_ok($$ select public.attach_charge_link((select id from public.patient_charges where stripe_price_id = 'price_linktest'), 'plink_again', 'https://buy.stripe.com/x') $$, '23505', null, 'a link is recorded once');
reset role;
select throws_ok($$ update public.patient_charges set checkout_url = 'https://example.test/pay' where stripe_price_id = 'price_linktest' $$, '23514', null, 'a payment address must be Stripe''s');
select throws_ok($$ update public.patient_charges set payment_link_id = 'bad id' where stripe_price_id = 'price_linktest' $$, '23514', null, 'a link id has Stripe''s form');
select ok(not has_function_privilege('anon', 'public.mark_charge_link_paid(uuid, text, text, integer)', 'EXECUTE'), 'anon cannot mark anything paid');

-- Product changes are recorded, by staff only, as themselves (S-495).
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.log_product_change('repriced', 'prod_test1', '{"from_pence": 18000, "to_pence": 20000}') $$, 'a doctor''s price change is recorded');
reset role;
select is((select count(*)::int from public.audit_log where entity = 'stripe_product' and actor_id = 'a0000000-0000-4000-8000-000000000001'), 1, 'with who made it');
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.log_product_change('created', 'prod_test2', '{}') $$, '42501', null, 'a patient cannot record one');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.log_product_change('deleted', 'prod_test1', '{}') $$, '22023', null, 'only the known changes');
reset role;

select * from finish();
rollback;
