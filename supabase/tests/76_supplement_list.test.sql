-- The supplement list, and the links a letter copies from it. The products here are fictional.
-- Ids from supabase/seed.sql: Gina (doctor) a..01 / b..01, Priya (PA) a..03, admin a..06, nurse a..07,
-- Eleanor (patient) a..11 / d..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.supplements'::regclass), 'row-level security is on and forced');
select ok(not has_table_privilege('anon', 'public.supplements', 'select'), 'nobody signed out reads the list');
select ok(not has_table_privilege('authenticated', 'public.supplements', 'delete'), 'nobody deletes from it');
select ok(not has_column_privilege('authenticated', 'public.supplements', 'created_by', 'insert'), 'nobody names someone else as the author');
select ok(not has_column_privilege('authenticated', 'public.letters', 'supplement_links', 'update'), 'nobody writes a letter''s links directly');
select ok(not has_column_privilege('authenticated', 'public.letters', 'supplement_links', 'insert'), 'nor when starting one');

-- The list ---------------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.supplements (name, brand, supplier, link, discount_code) values ('Test Magnesium', 'Example', 'Example Shop', 'https://shop.example.test/magnesium?size=90', 'EXAMPLE') $$, 'a doctor adds a supplement');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select lives_ok($$ insert into public.supplements (name, supplier, link) values ('Test Zinc', 'Example Shop', 'https://shop.example.test/zinc') $$, 'an admin adds another');
select throws_ok($$ insert into public.supplements (name, brand, supplier, link) values ('test magnesium ', 'example', 'example shop', 'https://other.example.test/') $$, '23505', null, 'the same product is listed once for a supplier');
select throws_ok($$ insert into public.supplements (name, supplier, link) values ('X', 'Y', 'http://shop.example.test/x') $$, '23514', null, 'http is refused');
select throws_ok($$ insert into public.supplements (name, supplier, link) values ('X', 'Y', 'javascript:alert(1)') $$, '23514', null, 'and a script');
select throws_ok($$ insert into public.supplements (name, supplier, link) values ('X', 'Y', 'https://shop.example.test@evil.example.test/') $$, '23514', null, 'and an address hiding another');
select throws_ok($$ insert into public.supplements (name, supplier, link) values ('X', 'Y', 'https://shop.example.test/a b') $$, '23514', null, 'and one with a space');
reset role;
select is((select created_by from public.supplements where name = 'Test Magnesium'), 'a0000000-0000-4000-8000-000000000001'::uuid, 'who added it is kept');

select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.supplements where name like 'Test %'), 2, 'a nurse reads the list');
select throws_ok($$ insert into public.supplements (name, supplier, link) values ('X', 'Y', 'https://shop.example.test/x') $$, '42501', null, 'but does not add to it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.supplements where name like 'Test %'), 2, 'so does a PA');
select results_eq($$ with changed as (update public.supplements set name = 'Changed' returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'who changes nothing');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.supplements), 0, 'a patient does not read it');
reset role;

-- In a letter -------------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.letters (patient_id, author_id, title, content) values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Letter 76', '{"summary":"Hello."}') $$, 'a letter is started');
select is((select supplement_links from public.letters where title = 'Letter 76'), '[]'::jsonb, 'with no supplement added by itself');
select lives_ok($$ update public.letters set supplement_ids = array[(select id from public.supplements where name = 'Test Zinc'), (select id from public.supplements where name = 'Test Magnesium')] where title = 'Letter 76' $$, 'the doctor chooses two');
select is((select supplement_links -> 0 ->> 'name' from public.letters where title = 'Letter 76'), 'Test Zinc', 'kept in the order chosen');
select is((select supplement_links -> 1 ->> 'link' from public.letters where title = 'Letter 76'), 'https://shop.example.test/magnesium?size=90', 'with the link from the list');
select is((select supplement_links -> 1 ->> 'code' from public.letters where title = 'Letter 76'), 'EXAMPLE', 'and its code');
select throws_ok($$ update public.letters set supplement_links = '[{"link":"https://evil.example.test/"}]' where title = 'Letter 76' $$, '42501', null, 'a link cannot be written by hand');
select throws_ok($$ update public.letters set supplement_ids = array[gen_random_uuid()] where title = 'Letter 76' $$, '22023', null, 'nor something not on the list');
select lives_ok($$ update public.supplements set archived_at = now() where name = 'Test Zinc' $$, 'one is taken off the list');
select throws_ok($$ update public.letters set supplement_ids = supplement_ids where title = 'Letter 76' $$, '22023', null, 'the draft then asks for it to be removed');
select lives_ok($$ update public.letters set supplement_ids = array[(select id from public.supplements where name = 'Test Magnesium')] where title = 'Letter 76' $$, 'once removed it saves');
select lives_ok($$ update public.supplements set discount_code = 'CHANGED' where name = 'Test Magnesium' $$, 'its code then changes on the list');
select throws_like($$ select public.sign_letter((select id from public.letters where title = 'Letter 76')) $$, 'A supplement in this letter has changed%', 'so the letter is not signed with the old one');
select lives_ok($$ update public.supplements set discount_code = 'EXAMPLE', archived_at = now() where name = 'Test Magnesium' $$, 'the code is put back, and the product taken off the list');
select throws_like($$ select public.sign_letter((select id from public.letters where title = 'Letter 76')) $$, 'A supplement in this letter has changed%', 'nor is it signed with a product off the list');
select lives_ok($$ update public.supplements set archived_at = null where name = 'Test Magnesium' $$, 'the product returns to the list');
select lives_ok($$ select public.sign_letter((select id from public.letters where title = 'Letter 76')) $$, 'and the letter, matching the list again, is signed');
select lives_ok($$ update public.supplements set link = 'https://elsewhere.example.test/', discount_code = 'NEW' where name = 'Test Magnesium' $$, 'the list changes later');
select is((select supplement_links -> 0 ->> 'code' from public.letters where title = 'Letter 76'), 'EXAMPLE', 'the signed letter does not');
select results_eq($$ with changed as (update public.letters set supplement_ids = '{}' where title = 'Letter 76' returning 1) select count(*)::int from changed $$, $$ values (0) $$, 'nor can anyone change it');
reset role;
select throws_ok($$ update public.letters set supplement_ids = '{}' where title = 'Letter 76' $$, '42501', null, 'whoever asks');

select * from finish();
rollback;
