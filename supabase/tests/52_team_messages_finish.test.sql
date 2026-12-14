-- Team messages, finished: @channel, pins, saved messages, muting, mark all read, removing people,
-- renaming, the wider reactions and mention emails. Ids from supabase/seed.sql: Gina (doctor) a..01,
-- Priya (PA) a..03, admin a..06, Nora (nurse) a..07, Eleanor (patient) a..11.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
create temp table ids (name text primary key, id uuid);
grant select, insert on ids to authenticated;

-- Priya makes a private channel with Gina and Nora, and an open one.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
insert into ids values ('private', public.create_chat_channel('finish-private', null, true,
  array['a0000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000007'::uuid]));
insert into ids values ('open', public.create_chat_channel('finish-open', null, false, array['a0000000-0000-4000-8000-000000000001'::uuid]));
insert into ids values ('taken', public.create_chat_channel('finish-taken', null, false, '{}'));
reset role;

-- Nora mutes the private channel.
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select lives_ok($$ select public.set_chat_muted((select id from ids where name = 'private'), true) $$, 'a member mutes a conversation');
select is((select muted from public.my_chat_conversations() where channel_id = (select id from ids where name = 'private')), true, 'and sees it as muted');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.chat_mutes), 0, 'nobody else sees who muted what');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select throws_ok($$ select public.set_chat_muted((select id from ids where name = 'private'), true) $$, '42501', null, 'only members mute a conversation');
reset role;

-- @channel tells everyone who has not muted the conversation; a direct mention always tells.
delete from public.notifications where user_id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000007');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
insert into ids values ('everyone', public.post_chat_message((select id from ids where name = 'private'), '@channel the clinic closes early today', null, null, null));
reset role;
select is((select mentions_everyone from public.chat_messages where id = (select id from ids where name = 'everyone')), true, '@channel is recorded');
select is((select count(*)::int from public.notifications where user_id = 'a0000000-0000-4000-8000-000000000001' and body like '%mentioned everyone%'), 1, '@channel tells each member');
select is((select count(*)::int from public.notifications where user_id = 'a0000000-0000-4000-8000-000000000007'), 0, 'but not one who muted the conversation');
select is((select count(*)::int from public.notifications where user_id = 'a0000000-0000-4000-8000-000000000003'), 0, 'nor the author');

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
insert into ids values ('direct', public.post_chat_message((select id from ids where name = 'private'), 'Nora, can you check this?', null, array['a0000000-0000-4000-8000-000000000007'::uuid], null));
insert into ids values ('code', public.post_chat_message((select id from ids where name = 'private'), 'Type `@channel` to tell everyone', null, null, null));
reset role;
select is((select count(*)::int from public.notifications where user_id = 'a0000000-0000-4000-8000-000000000007'), 1, 'a direct mention reaches a member who muted');
select is((select mentions_everyone from public.chat_messages where id = (select id from ids where name = 'code')), false, '@channel inside code mentions nobody');

-- Muted conversations do not count as unread.
update public.chat_members set last_read_at = now() - interval '1 minute' where user_id = 'a0000000-0000-4000-8000-000000000007';
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select ok((select unread from public.my_chat_conversations() where channel_id = (select id from ids where name = 'private')) > 0, 'a muted conversation still has its unread messages');
select lives_ok($$ select public.mark_all_chat_read() $$, 'marking everything read');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select coalesce(sum(unread), 0)::int from public.my_chat_conversations()), 0, 'clears every count');
reset role;

-- Pins: any member, any message not removed; kept when unpinned.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is(public.toggle_chat_pin((select id from ids where name = 'everyone')), true, 'a member pins a message');
select is((select count(*)::int from public.chat_pins where channel_id = (select id from ids where name = 'private') and unpinned_at is null), 1, 'members see the pin');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select is((select count(*)::int from public.chat_pins where channel_id = (select id from ids where name = 'private')), 0, 'an admin outside a private channel sees no pins');
select throws_ok($$ select public.toggle_chat_pin((select id from ids where name = 'everyone')) $$, '42501', null, 'nor pins in it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is(public.toggle_chat_pin((select id from ids where name = 'everyone')), false, 'another member unpins it');
select is(public.toggle_chat_pin((select id from ids where name = 'everyone')), true, 'and pins it again');
select throws_ok($$ insert into public.chat_pins (message_id, channel_id, pinned_by) values ((select id from ids where name = 'direct'), (select id from ids where name = 'private'), 'a0000000-0000-4000-8000-000000000007') $$, '42501', null, 'pins are written only through the function');
reset role;
select is((select count(*)::int from public.audit_log where entity = 'chat_pins'), 3, 'pinning and unpinning are in the audit log');

-- Saved messages are private to the person who saved them.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is(public.toggle_chat_saved((select id from ids where name = 'direct')), true, 'a member saves a message');
select is((select count(*)::int from public.chat_saved_messages), 1, 'and sees it on their list');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.chat_saved_messages), 0, 'nobody else sees it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select throws_ok($$ select public.toggle_chat_saved((select id from ids where name = 'direct')) $$, '42501', null, 'a message out of sight cannot be saved');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is(public.toggle_chat_saved((select id from ids where name = 'direct')), false, 'saving again takes it off the list');
select is((select count(*)::int from public.chat_saved_messages where removed_at is null), 0, 'which is then empty');
select lives_ok($$ select public.toggle_chat_reaction((select id from ids where name = 'direct'), 'celebrate') $$, 'one of the new reactions');
select throws_ok($$ select public.toggle_chat_reaction((select id from ids where name = 'direct'), 'party') $$, '23514', null, 'still only the fixed set');
reset role;

-- Removing people: private channels only, by the maker or an admin.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.remove_chat_member((select id from ids where name = 'private'), 'a0000000-0000-4000-8000-000000000007') $$, '42501', null, 'a member who did not make the channel cannot remove people');
select throws_ok($$ select public.rename_chat_channel((select id from ids where name = 'private'), 'renamed') $$, '42501', null, 'nor rename it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select throws_ok($$ select public.remove_chat_member((select id from ids where name = 'open'), 'a0000000-0000-4000-8000-000000000001') $$, '22023', null, 'nobody is removed from an open channel');
select throws_ok($$ select public.remove_chat_member((select id from ids where name = 'private'), 'a0000000-0000-4000-8000-000000000003') $$, '22023', null, 'the maker leaves rather than removes themselves');
select lives_ok($$ select public.remove_chat_member((select id from ids where name = 'private'), 'a0000000-0000-4000-8000-000000000007') $$, 'the maker removes a member');
select throws_ok($$ select public.remove_chat_member((select id from ids where name = 'private'), 'a0000000-0000-4000-8000-000000000007') $$, '22023', null, 'once');
reset role;
select ok((select left_at is not null from public.chat_members where channel_id = (select id from ids where name = 'private') and user_id = 'a0000000-0000-4000-8000-000000000007'), 'the membership row is kept');
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.chat_messages where channel_id = (select id from ids where name = 'private')), 0, 'and the person removed reads nothing more');
reset role;

-- Renaming keeps the earlier name.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.rename_chat_channel((select id from ids where name = 'open'), 'Finish Renamed') $$, 'the maker renames a channel');
select is((select name from public.chat_channels where id = (select id from ids where name = 'open')), 'finish-renamed', 'the new name is tidied');
select throws_ok($$ select public.rename_chat_channel((select id from ids where name = 'open'), '!!') $$, '22023', null, 'a name needs letters or numbers');
select throws_ok($$ select public.rename_chat_channel((select id from ids where name = 'open'), 'finish-taken') $$, '23505', null, 'open channel names stay unique');
reset role;
select is((select old_name from private.chat_channel_renames where channel_id = (select id from ids where name = 'open')), 'finish-open', 'the earlier name is kept');

-- Mention emails: for the daily job only, once per mention.
select ok(not has_function_privilege('authenticated', 'public.chat_mentions_to_email()', 'execute'), 'signed-in people cannot list who has mentions waiting');
select ok(not has_function_privilege('authenticated', 'public.record_chat_mention_email(uuid, timestamptz)', 'execute'), 'or record an email');
select ok(has_function_privilege('service_role', 'public.chat_mentions_to_email()', 'execute'), 'the server job can');
update public.chat_messages set created_at = now() - interval '2 hours' where id = (select id from ids where name = 'everyone');
update public.chat_members set last_read_at = now() - interval '3 hours' where user_id = 'a0000000-0000-4000-8000-000000000001' and channel_id = (select id from ids where name = 'private');
select is((select mentions from public.chat_mentions_to_email() where user_id = 'a0000000-0000-4000-8000-000000000001'), 1, 'an unread mention over an hour old is due');
select is((select conversations from public.chat_mentions_to_email() where user_id = 'a0000000-0000-4000-8000-000000000001'), array['#finish-private'], 'named by its conversation');
select is((select count(*)::int from public.chat_mentions_to_email() where user_id = 'a0000000-0000-4000-8000-000000000007'), 0, 'not for a member who has since left');
set local role service_role;
select lives_ok($$ select public.record_chat_mention_email('a0000000-0000-4000-8000-000000000001', (select through from public.chat_mentions_to_email() where user_id = 'a0000000-0000-4000-8000-000000000001')) $$, 'the job records what it emailed');
select is((select count(*)::int from public.chat_mentions_to_email() where user_id = 'a0000000-0000-4000-8000-000000000001'), 0, 'and the same mention is not emailed again');
select throws_ok($$ select public.record_chat_mention_email('a0000000-0000-4000-8000-000000000001', now() + interval '1 day') $$, '22023', null, 'nor can a time to come be recorded');
reset role;

select ok(not has_function_privilege('anon', 'public.toggle_chat_pin(uuid)', 'execute'), 'nobody signed out can pin');

select * from finish();
rollback;
