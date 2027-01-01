-- The research choice, and referrals mentioned in a recorded call. Ids from supabase/seed.sql: Gina (doctor) a..01 / b..01,
-- Laura (doctor) a..02, Priya (PA) a..03, nurse a..07, Eleanor (patient) a..11 / d..01.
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
-- The latest answer to each, as "research/named".
create function pg_temp.choice(_patient uuid) returns text language sql as $$
  select concat_ws('/',
    (select c.granted::text from public.consents c where c.patient_id = _patient and c.consent_type = 'research' order by c.changed_at desc, c.created_at desc limit 1),
    coalesce((select c.granted::text from public.consents c where c.patient_id = _patient and c.consent_type = 'research_named' order by c.changed_at desc, c.created_at desc limit 1), 'never'));
$$;
insert into public.patient_profiles (id, clinic_ref, first_name, last_name, date_of_birth) values
  ('d8500000-0000-4000-8000-000000000001', 'TEST-85A', 'Test', 'Research', '1980-01-01');

-- Research ------------------------------------------------------------------------------------------------------

select ok(not has_function_privilege('anon', 'public.set_research_choice(uuid, text, text, boolean)', 'execute'), 'nobody signed out records a choice');
select ok(not has_column_privilege('authenticated', 'public.consents', 'recorded_by', 'insert'), 'nobody records a consent as someone else');
select ok(not has_table_privilege('authenticated', 'public.consents', 'update'), 'a consent is never edited');

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ insert into public.consents (patient_id, consent_type, version, granted) values ('d0000000-0000-4000-8000-000000000001', 'research_named', '1', true) $$, '42501', null, 'named research is not recorded on its own');
select lives_ok($$ insert into public.consents (patient_id, consent_type, version, granted) values ('d0000000-0000-4000-8000-000000000001', 'research', '2026-12-18', true) $$, 'the earlier way of agreeing still works');
reset role;
select is(pg_temp.choice('d0000000-0000-4000-8000-000000000001'), 'true/never', 'and agrees to anonymised research only');
select ok(private.has_research_consent('d0000000-0000-4000-8000-000000000001'), 'she counts in the research figures');

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'named', 'v2', false) $$, '42501', 'Named research is not offered yet.', 'named research is shut until it is approved');
select throws_ok($$ update private.research_settings set named_offered = true $$, '42501', null, 'and nobody signed in opens it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select throws_ok($$ select public.set_research_choice('d8500000-0000-4000-8000-000000000001', 'named', 'v2', true) $$, '42501', 'Named research is not offered yet.', 'for staff too');
reset role;
update private.research_settings set named_offered = true;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select lives_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'named', 'v2', false) $$, 'a patient chooses named research');
reset role;
select is(pg_temp.choice('d0000000-0000-4000-8000-000000000001'), 'true/true', 'both are recorded');
select is((select count(distinct changed_at)::int from public.consents where patient_id = 'd0000000-0000-4000-8000-000000000001' and version = 'v2'), 1, 'at the same moment');
select is((select count(*)::int from public.consents where version = 'v2' and recorded_by = 'a0000000-0000-4000-8000-000000000011' and not in_person), 2, 'by her');
select ok(private.has_research_consent('d0000000-0000-4000-8000-000000000001'), 'anonymised figures still count her');

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select lives_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'anonymised', 'v2', false) $$, 'she goes back to anonymised');
reset role;
select is(pg_temp.choice('d0000000-0000-4000-8000-000000000001'), 'true/false', 'which ends the named part only');
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select throws_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'named', 'v2', true) $$, 'P0001', null, 'and staff cannot put her back to named');
select lives_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'anonymised', 'v2', true) $$, 'but can confirm anonymised');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select lives_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'none', 'v2', false) $$, 'and then to none');
select throws_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'all', 'v2', false) $$, '22023', null, 'only the three choices exist');
select throws_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'none', ' ', false) $$, '22023', null, 'the wording is always named');
select throws_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'named', 'v2', true) $$, '42501', null, 'a patient cannot record it as staff');
select throws_ok($$ select public.set_research_choice('d8500000-0000-4000-8000-000000000001', 'named', 'v2', false) $$, '42501', null, 'or for someone else');
reset role;
select ok(not private.has_research_consent('d0000000-0000-4000-8000-000000000001'), 'none takes her out of the figures');

select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select lives_ok($$ select public.set_research_choice('d8500000-0000-4000-8000-000000000001', 'anonymised', 'v2', true) $$, 'a nurse records a choice given in person');
select throws_ok($$ select public.set_research_choice('d8500000-0000-4000-8000-000000000001', 'anonymised', 'v2', false) $$, '42501', null, 'but never as if the patient had made it');
reset role;
select results_eq($$ select consent_type::text, recorded_by, in_person from public.consents where patient_id = 'd8500000-0000-4000-8000-000000000001' $$,
  $$ values ('research', 'a0000000-0000-4000-8000-000000000007'::uuid, true) $$, 'with who recorded it, and no answer to a question not asked');
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select throws_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'anonymised', 'v2', true) $$, 'P0001', null, 'staff cannot undo a no the patient gave themselves');
select lives_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'none', 'v2', true) $$, 'but can always record a no');
select throws_ok($$ select public.set_research_choice('d0000000-0000-4000-8000-000000000001', 'anonymised', 'v2', true) $$, 'P0001', null, 'which does not open the way to a yes');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ select public.set_research_choice('d8500000-0000-4000-8000-000000000001', 'none', 'v2', true) $$, '42501', null, 'a PA does not');
reset role;

-- Referral prompts ------------------------------------------------------------------------------------------------

insert into public.clinical_notes (id, patient_id, author_id, title, body) values
  ('e8500000-0000-4000-8000-000000000001', 'd8500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Call', 'Text');
insert into public.call_recordings (id, patient_id, recorded_by, storage_path, status, note_id) values
  ('c8500000-0000-4000-8000-000000000001', 'd8500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'd8500000-0000-4000-8000-000000000001/a.webm', 'transcribed', 'e8500000-0000-4000-8000-000000000001'),
  ('c8500000-0000-4000-8000-000000000002', 'd8500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'd8500000-0000-4000-8000-000000000001/b.webm', 'transcribing', null);
insert into public.letters (id, patient_id, author_id, kind, title, letter_date, content) values
  ('f8500000-0000-4000-8000-000000000001', 'd8500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'referral', 'Referral', current_date, '{}'),
  ('f8500000-0000-4000-8000-000000000002', 'd8500000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'consultation', 'Letter', current_date, '{}'),
  ('f8500000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'referral', 'Another patient', current_date, '{}');

select ok(not has_function_privilege('authenticated', 'public.save_referral_prompts(uuid, text[])', 'execute'), 'only the server adds prompts');
select ok(not has_table_privilege('authenticated', 'public.referral_prompts', 'insert'), 'nobody adds one by hand');
select ok(not has_column_privilege('authenticated', 'public.referral_prompts', 'speciality', 'update'), 'or changes what was mentioned');

select pg_temp.become_server();
select is(public.save_referral_prompts('c8500000-0000-4000-8000-000000000001', array['cardiology', 'urology', 'cardiology']), 2, 'the server saves each speciality once');
select is(public.save_referral_prompts('c8500000-0000-4000-8000-000000000001', array['cardiology']), 0, 'and a second delivery adds nothing');
select is(public.save_referral_prompts('c8500000-0000-4000-8000-000000000002', array['cardiology']), 0, 'nothing without a note');
select throws_ok($$ select public.save_referral_prompts('c8500000-0000-4000-8000-000000000001', array['words from the call']) $$, '23514', null, 'free text is refused');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.referral_prompts), 2, 'a doctor sees them');
select throws_ok($$ update public.referral_prompts set letter_id = 'f8500000-0000-4000-8000-000000000002' where speciality = 'cardiology' $$, '42501', null, 'a consultation letter does not answer one');
select throws_ok($$ update public.referral_prompts set letter_id = 'f8500000-0000-4000-8000-000000000003' where speciality = 'cardiology' $$, '42501', null, 'or another patient''s letter');
select lives_ok($$ update public.referral_prompts set letter_id = 'f8500000-0000-4000-8000-000000000001' where speciality = 'cardiology' $$, 'a referral letter does');
select results_eq($$ with c as (update public.referral_prompts set dismissed_at = now() where speciality = 'urology' returning 1) select count(*)::int from c $$, $$ values (1) $$, 'she dismisses the other');
select results_eq($$ with c as (update public.referral_prompts set dismissed_at = null where speciality = 'urology' returning 1) select count(*)::int from c $$, $$ values (0) $$, 'for good');
reset role;
select is((select count(*)::int from public.audit_log where entity = 'referral_prompts' and actor_id = 'a0000000-0000-4000-8000-000000000001'), 2, 'what she did is logged');
select is((select count(*)::int from public.letters where patient_id = 'd8500000-0000-4000-8000-000000000001'), 2, 'a prompt never writes a letter');

select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.referral_prompts), 0, 'a nurse sees none');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.referral_prompts), 0, 'nor does a patient');
reset role;

select * from finish();
rollback;
