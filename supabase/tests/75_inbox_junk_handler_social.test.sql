-- The inbox: Junk, who is handling a conversation, and social messages for a doctor who is also an admin.
-- Ids from supabase/seed.sql: Gina (doctor) a..01, Laura (doctor) a..02, Priya (PA) a..03, health coach
-- a..05, admin a..06, nurse a..07, Eleanor (patient) a..11 / d..01 with contact ghl_contact_demo_eh.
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
  perform set_config('request.jwt.claims', '{}', true);
  set local role service_role;
end;
$$;

-- Here, as in the clinic, Gina is both a doctor and an admin.
insert into public.user_roles (user_id, role) values ('a0000000-0000-4000-8000-000000000001', 'admin');

select ok(not has_table_privilege('anon', 'public.conversation_states', 'select'), 'nobody signed out reads a state');
select ok(not has_table_privilege('authenticated', 'public.conversation_states', 'insert, update, delete'), 'nobody writes a state directly');
select ok(not has_function_privilege('anon', 'public.set_conversation_junk(text, boolean)', 'execute'), 'nobody signed out moves a conversation');

select pg_temp.become_server();
select lives_ok(format($$ select public.store_ghl_messages('ghl_contact_demo_eh', '[
  {"id":"j0","channel":"email","direction":"inbound","body":"Long ago","sent_at":"%s"},
  {"id":"j1","channel":"email","direction":"inbound","body":"By email","sent_at":"%s"},
  {"id":"j2","channel":"instagram","direction":"inbound","body":"By Instagram","sent_at":"%s"}
]'::jsonb) $$, now() - interval '40 days', now() - interval '3 hours', now() - interval '2 hours'), 'a patient writes by email and on Instagram');
select lives_ok(format($$ select public.store_ghl_messages('ghl_social_75', '[{"id":"j3","channel":"facebook","direction":"inbound","body":"By Facebook","from":"Sam Social","sent_at":"%s"}]'::jsonb) $$, now() - interval '1 hour'), 'a stranger writes on Facebook');
select lives_ok(format($$ select public.store_ghl_messages('ghl_lead_75', '[{"id":"j4","channel":"email","direction":"inbound","body":"An offer","from":"Lee Lead","sent_at":"%s"}]'::jsonb) $$, now() - interval '1 hour'), 'another by email');
select lives_ok(format($$ select public.store_ghl_messages('ghl_mixed_75', '[
  {"id":"j6","channel":"email","direction":"inbound","body":"No name on this one","sent_at":"%s"},
  {"id":"j7","channel":"instagram","direction":"inbound","body":"With a name","from":"Mo Mixed 07700 900000","sent_at":"%s"}
]'::jsonb) $$, now() - interval '2 hours', now() - interval '1 hour'), 'and one by email without a name, then on Instagram with one');
reset role;

-- Social messages -----------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.patient_messages where channel in ('facebook', 'instagram')), 0, 'a PA reads no social message');
select is((select preview from public.patient_conversations(false) where patient_id = 'd0000000-0000-4000-8000-000000000001'), 'By email', 'the preview passes over the social one');
select is((select unread from public.patient_conversations(false) where patient_id = 'd0000000-0000-4000-8000-000000000001'), 1, 'and so does the unread count, which leaves out what is older than 30 days');
select is((select count(*)::int from public.contact_conversations(false) where ghl_contact_id = 'ghl_social_75'), 0, 'a social conversation is not listed');
select is((select label from public.contact_conversations(false) where ghl_contact_id = 'ghl_mixed_75'), 'Unknown contact', 'nor is the name that came with a social message shown');
select throws_ok($$ select public.link_unmatched_contact('ghl_social_75', (select id from public.patient_profiles where ghl_contact_id is null and archived_at is null and user_id is distinct from 'a0000000-0000-4000-8000-000000000003' limit 1)) $$, '22023', 'Those messages could not be found, or have already been linked.', 'a PA cannot link a conversation they may not read');
select throws_ok($$ select public.link_unmatched_contact('ghl_nobody', (select id from public.patient_profiles where ghl_contact_id is null and archived_at is null and user_id is distinct from 'a0000000-0000-4000-8000-000000000003' limit 1)) $$, '22023', 'Those messages could not be found, or have already been linked.', 'and hears the same about one that does not exist');
select throws_ok($$ select public.set_conversation_junk('ghl_social_75', true) $$, '42501', null, 'nor can a PA move it');
select throws_ok($$ select public.set_conversation_handler('ghl_social_75', 'a0000000-0000-4000-8000-000000000003') $$, '42501', null, 'or say who handles it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select is((select count(*)::int from public.patient_messages where channel in ('facebook', 'instagram')), 0, 'nor an admin who is not a doctor');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.patient_messages where channel in ('facebook', 'instagram')), 0, 'nor a doctor who is not an admin');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.patient_messages where ghl_message_id in ('j2', 'j3')), 2, 'a doctor who is also an admin reads both');
select is((select preview from public.patient_conversations(false) where patient_id = 'd0000000-0000-4000-8000-000000000001'), 'By Instagram', 'sees them in the inbox');
select is((select label from public.contact_conversations(false) where ghl_contact_id = 'ghl_social_75'), 'Sam Social', 'and the stranger''s conversation');
select is((select label from public.contact_conversations(false) where ghl_contact_id = 'ghl_mixed_75'), 'Mo Mixed 07700 900000', 'and the name on a social message');
select lives_ok($$ select public.set_conversation_handler('ghl_social_75', 'a0000000-0000-4000-8000-000000000001') $$, 'and takes it on');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.conversation_states where ghl_contact_id = 'ghl_social_75'), 0, 'whose state a PA does not see');
reset role;

-- Junk ------------------------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select set_config('test.unread', public.contact_unread_count()::text, true);
select lives_ok($$ select public.set_conversation_junk('ghl_lead_75', true) $$, 'a PA moves a contact to Junk');
select is(public.contact_unread_count(), current_setting('test.unread')::int - 1, 'it leaves the unread count');
select is((select count(*)::int from public.contact_conversations(false) where ghl_contact_id = 'ghl_lead_75'), 0, 'and the inbox');
select is((select count(*)::int from public.contact_conversations(true) where ghl_contact_id = 'ghl_lead_75'), 1, 'and is in Junk');
reset role;
select is((select junked_by from public.conversation_states where ghl_contact_id = 'ghl_lead_75'), 'a0000000-0000-4000-8000-000000000003'::uuid, 'with who moved it');

select pg_temp.become_server();
select lives_ok(format($$ select public.store_ghl_messages('ghl_lead_75', '[{"id":"j5","channel":"email","direction":"inbound","body":"Another offer","sent_at":"%s"}]'::jsonb) $$, now()), 'they write again');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select is((select preview from public.contact_conversations(true) where ghl_contact_id = 'ghl_lead_75'), 'Another offer', 'and, not being a patient, stay in Junk');
select lives_ok($$ select public.set_conversation_junk('ghl_lead_75', true) $$, 'an admin presses Junk again');
reset role;
select is((select junked_by from public.conversation_states where ghl_contact_id = 'ghl_lead_75'), 'a0000000-0000-4000-8000-000000000003'::uuid, 'the first person stands');
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select lives_ok($$ select public.set_conversation_junk('ghl_lead_75', false) $$, 'the admin moves it back');
select is((select count(*)::int from public.contact_conversations(false) where ghl_contact_id = 'ghl_lead_75'), 1, 'it is in the inbox');
reset role;
select is((select count(*)::int from public.audit_log where entity = 'conversation_states' and action = 'updated' and actor_id = 'a0000000-0000-4000-8000-000000000006'), 1, 'and the activity log says who');
select is((select count(*)::int from public.patient_messages where ghl_contact_id = 'ghl_lead_75'), 2, 'nothing was deleted');

-- A patient's conversation too; everyone on the team sees the state, and only PAs and admins change it.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.set_conversation_junk('ghl_contact_demo_eh', true) $$, 'a patient''s conversation goes to Junk');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.patient_message_inbox() where patient_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'a nurse no longer has it in the inbox');
select is((select count(*)::int from public.patient_conversations(true) where patient_id = 'd0000000-0000-4000-8000-000000000001'), 1, 'but finds it in Junk');
select ok((select junked_at is not null from public.conversation_states where ghl_contact_id = 'ghl_contact_demo_eh'), 'and reads the state');
select throws_ok($$ select public.set_conversation_junk('ghl_contact_demo_eh', false) $$, '42501', null, 'but does not change it');
select throws_ok($$ select public.set_conversation_handler('ghl_contact_demo_eh', 'a0000000-0000-4000-8000-000000000007') $$, '42501', null, 'nor who handles it');
select is((select count(*)::int from public.contact_conversations(false)), 0, 'and contacts who are not patients are not listed');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.conversation_states), 0, 'a patient reads no state');
select throws_ok($$ select public.set_conversation_junk('ghl_contact_demo_eh', false) $$, '42501', null, 'nor changes one');
select is((select count(*)::int from public.patient_conversations(true)), 0, 'nor lists Junk');
reset role;

-- A patient who writes again comes back to the inbox; the clinic's reply and imported history do not do it.
select pg_temp.become_server();
select lives_ok(format($$ select public.store_ghl_messages('ghl_contact_demo_eh', '[
  {"id":"j8","channel":"email","direction":"inbound","body":"Imported later","sent_at":"%s"},
  {"id":"j9","channel":"email","direction":"outbound","body":"From the clinic","sent_at":"%s"}
]'::jsonb) $$, now() - interval '60 days', now()), 'an old message and a reply arrive');
reset role;
select ok((select junked_at is not null from public.conversation_states where ghl_contact_id = 'ghl_contact_demo_eh'), 'the patient is still in Junk');
select pg_temp.become_server();
select lives_ok(format($$ select public.store_ghl_messages('ghl_contact_demo_eh', '[{"id":"j10","channel":"whatsapp","direction":"inbound","body":"I feel unwell","sent_at":"%s"}]'::jsonb) $$, now()), 'the patient writes again');
reset role;
select ok((select junked_at is null and junked_by is null from public.conversation_states where ghl_contact_id = 'ghl_contact_demo_eh'), 'and leaves Junk');
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.patient_conversations(false) where patient_id = 'd0000000-0000-4000-8000-000000000001' and unread > 0), 1, 'back in the inbox as unread');
reset role;

-- Who is handling it --------------------------------------------------------------------------------------

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.set_conversation_handler('ghl_lead_75', 'a0000000-0000-4000-8000-000000000004') $$, 'a PA names a colleague');
select ok((select handled_by_name is not null from public.contact_conversations(false) where ghl_contact_id = 'ghl_lead_75'), 'the inbox shows their name');
select throws_ok($$ select public.set_conversation_handler('ghl_lead_75', 'a0000000-0000-4000-8000-000000000011') $$, '22023', null, 'not a patient');
reset role;
update public.staff_profiles set active = false where user_id = 'a0000000-0000-4000-8000-000000000005';
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ select public.set_conversation_handler('ghl_lead_75', 'a0000000-0000-4000-8000-000000000005') $$, '22023', null, 'nor someone who has left');
select throws_ok($$ select public.set_conversation_handler('ghl_nobody', 'a0000000-0000-4000-8000-000000000003') $$, '42501', null, 'nor for a conversation that does not exist');

-- A contact in Junk who becomes a patient comes out of it, and keeps who is handling them.
select lives_ok($$ select public.set_conversation_junk('ghl_lead_75', true) $$, 'back to Junk');
select lives_ok($$ select public.link_unmatched_contact('ghl_lead_75', (select id from public.patient_profiles where ghl_contact_id is null and archived_at is null and user_id is distinct from 'a0000000-0000-4000-8000-000000000003' limit 1)) $$, 'then linked to a patient');
reset role;
select ok((select junked_at is null and junked_by is null from public.conversation_states where ghl_contact_id = 'ghl_lead_75'), 'out of Junk');
select is((select handled_by from public.conversation_states where ghl_contact_id = 'ghl_lead_75'), 'a0000000-0000-4000-8000-000000000004'::uuid, 'still handled by the same person');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.set_conversation_handler('ghl_lead_75', null) $$, 'nobody handles it now');
reset role;
select is((select handled_by from public.conversation_states where ghl_contact_id = 'ghl_lead_75'), null, 'and the choice is cleared');

select * from finish();
rollback;
