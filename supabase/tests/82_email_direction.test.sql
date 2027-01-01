-- Emails stored as received are checked with GoHighLevel, and those the clinic sent are corrected.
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
update public.patient_messages set direction_checked_at = now();

select pg_temp.become_server();
select is(public.store_ghl_messages('ghl_lead_82', format('[
  {"id":"e1","conversation":"c82","channel":"email","direction":"inbound","subject":"Festive hours","body":"Newsletter","sent_at":"%1$s"},
  {"id":"e2","conversation":"c82","channel":"email","direction":"inbound","subject":"A question","body":"Hello","sent_at":"%1$s"},
  {"id":"e3","conversation":"c82","channel":"email","direction":"inbound","subject":"Gone","body":"Hello","sent_at":"%1$s"},
  {"id":"w1","conversation":"c82","channel":"whatsapp","direction":"inbound","body":"Hi","sent_at":"%1$s"}
]', now() - interval '1 day')::jsonb), 4, 'three emails and a WhatsApp are stored');
select results_eq($$ select conversation, cardinality(message_ids) from public.claim_emails_to_check(10) $$, $$ values ('c82'::text, 3) $$, 'only the emails are to be checked');
select is((select count(*)::int from public.claim_emails_to_check(10)), 0, 'one run at a time');
select is(public.confirm_email_directions('[{"id":"e1","direction":"outbound"},{"id":"e2","direction":"inbound"},{"id":"e3","direction":null},{"id":"w1","direction":"outbound"},{"id":"nobody","direction":"outbound"}]'), 1, 'one was sent by the clinic');
select is(public.confirm_email_directions('[{"id":"e2","direction":"outbound"}]'), 0, 'a confirmed one is not changed again');
select throws_ok($$ select public.confirm_email_directions('{"id":"e1"}') $$, '22023', null, 'a list is needed');
reset role;
select results_eq($$ select ghl_message_id, direction, direction_checked_at is not null from public.patient_messages where ghl_contact_id = 'ghl_lead_82' order by ghl_message_id $$,
  $$ values ('e1'::text, 'outbound'::text, true), ('e2', 'inbound', true), ('e3', 'inbound', true), ('w1', 'inbound', false) $$, 'the newsletter is sent, the rest stay as received');
update private.ghl_direction_check set started_at = '-infinity';
select pg_temp.become_server();
select is((select count(*)::int from public.claim_emails_to_check(10)), 0, 'nothing is left to check');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select is((select unread from public.contact_conversations(false) where ghl_contact_id = 'ghl_lead_82'), 3, 'the newsletter is no longer unread');
select throws_ok($$ select * from public.claim_emails_to_check(10) $$, '42501', null, 'staff cannot start a check');
select throws_ok($$ select public.confirm_email_directions('[]') $$, '42501', null, 'or say which way an email went');
reset role;
select ok(not has_function_privilege('anon', 'public.confirm_email_directions(jsonb)', 'execute'), 'nor can anyone signed out');

-- A reply copied after the conversation was last read still shows as unread.
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select lives_ok($$ select public.mark_contact_messages_read('ghl_lead_82') $$, 'the conversation is read');
select is((select unread from public.contact_conversations(false) where ghl_contact_id = 'ghl_lead_82'), 0, 'and nothing is unread');
reset role;
select pg_temp.become_server();
select is(public.store_ghl_email_thread('ghl_lead_82', 'x', format('[{"id":"late","known":true,"conversation":"c82","channel":"email","direction":"inbound","body":"Late","sent_at":"%s"}]', now() - interval '2 hours')::jsonb), 1, 'a reply from before then arrives late');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select is((select unread from public.contact_conversations(false) where ghl_contact_id = 'ghl_lead_82'), 1, 'and is unread');
reset role;

-- A thread: the clinic wrote first and the patient replied. Only the first was copied, as received.
select pg_temp.become_server();
select is(public.store_ghl_messages('ghl_thread_82', format('[{"id":"t1","conversation":"c83","channel":"email","direction":"inbound","subject":"Your plan","body":"From the clinic","sent_at":"%1$s"},
  {"id":"t2","conversation":"c83","channel":"email","direction":"inbound","subject":"Other","body":"Text nobody has","sent_at":"%1$s"}]', now() - interval '2 days')::jsonb), 2, 'two threads stand under their own ids');
select is(public.store_ghl_email_thread('ghl_thread_82', 't1', format('[
  {"id":"t1a","known":true,"conversation":"c83","channel":"email","direction":"outbound","subject":"Your plan","body":"From the clinic","sent_at":"%1$s"},
  {"id":"t1b","known":true,"conversation":"c83","channel":"email","direction":"inbound","subject":"Re: Your plan","body":"My reply","sent_at":"%2$s"}]', now() - interval '2 days', now() - interval '1 day')::jsonb), 1, 'the missing reply is stored');
select is(public.store_ghl_email_thread('ghl_thread_82', 't2', format('[
  {"id":"t2a","known":true,"conversation":"c83","channel":"email","direction":"outbound","body":"Something else","sent_at":"%1$s"}]', now() - interval '2 days')::jsonb), 1, 'a thread whose text differs adds its email');
select is(public.store_ghl_email_thread('ghl_thread_82', 't1', format('[
  {"id":"t1a","known":true,"conversation":"c83","channel":"email","direction":"outbound","body":"From the clinic","sent_at":"%1$s"}]', now())::jsonb), 0, 'running again stores nothing twice');
reset role;
select results_eq($$ select ghl_message_id, direction, body from public.patient_messages where ghl_contact_id = 'ghl_thread_82' order by ghl_message_id $$,
  $$ values ('t1a'::text, 'outbound'::text, 'From the clinic'::text), ('t1b', 'inbound', 'My reply'), ('t2', 'inbound', 'Text nobody has'), ('t2a', 'outbound', 'Something else') $$,
  'the clinic''s email is sent, the reply is received, and unmatched text is kept as received');
select ok(not has_function_privilege('authenticated', 'public.store_ghl_email_thread(text, text, jsonb)', 'execute'), 'staff cannot store a thread');
select * from finish();
rollback;
