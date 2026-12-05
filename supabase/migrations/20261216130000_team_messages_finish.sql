-- Team messages, finished as the clinic's replacement for Slack (December 2026).
--
-- Adds to 20261205120000_team_messages.sql:
--   * @channel, which mentions everyone in the conversation, each with a notice in the bell;
--   * pinned messages per conversation (any member pins or unpins), kept when unpinned;
--   * saved messages, private to the person who saved them;
--   * muting a conversation: it no longer counts as unread and gives no notice, except a direct mention;
--   * marking everything read;
--   * removing someone from a private channel, and renaming a channel (its maker, or an admin); the
--     earlier names are kept;
--   * a wider set of reactions;
--   * the daily email about mentions left unread for over an hour, sent once per mention: count and
--     conversation names only, never the text.
-- As before, every write goes through a function; signed-in people only read, through row-level security.

-- @channel ------------------------------------------------------------------------------------------------

alter table public.chat_messages add column mentions_everyone boolean not null default false;
comment on column public.chat_messages.mentions_everyone is 'The message says @channel: everyone in the conversation is mentioned.';

-- Reactions: the original six, and ten more. ------------------------------------------------------------------

alter table public.chat_reactions drop constraint chat_reactions_reaction_check;
alter table public.chat_reactions add constraint chat_reactions_reaction_check check (reaction in (
  'thumbs-up', 'done', 'seen', 'thanks', 'heart', 'question',
  'thumbs-down', 'laugh', 'celebrate', 'clap', 'thinking', 'sad', 'surprised', 'fire', 'spot-on', 'on-it'
));
comment on table public.chat_reactions is 'A reaction from a fixed set of sixteen. Taking one back sets removed_at.';

-- Tables ------------------------------------------------------------------------------------------------------

create table public.chat_pins (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.chat_messages (id) on delete restrict,
  channel_id uuid not null references public.chat_channels (id) on delete restrict,
  pinned_by uuid not null references public.profiles (id) on delete restrict,
  pinned_at timestamptz not null default now(),
  unpinned_at timestamptz,
  unpinned_by uuid references public.profiles (id) on delete restrict,
  constraint chat_pins_unpinned check ((unpinned_at is null) = (unpinned_by is null))
);
comment on table public.chat_pins is 'A message pinned in its conversation, for every member to find. Unpinning sets unpinned_at; the row is kept.';
create index chat_pins_channel_idx on public.chat_pins (channel_id, pinned_at);
create index chat_pins_pinned_by_idx on public.chat_pins (pinned_by);
create index chat_pins_unpinned_by_idx on public.chat_pins (unpinned_by);

create table public.chat_saved_messages (
  user_id uuid not null references public.profiles (id) on delete restrict,
  message_id uuid not null references public.chat_messages (id) on delete restrict,
  saved_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (user_id, message_id)
);
comment on table public.chat_saved_messages is 'A message a staff member saved for later. Private to them. Taking it off the list sets removed_at.';
create index chat_saved_messages_message_idx on public.chat_saved_messages (message_id);

create table public.chat_mutes (
  channel_id uuid not null references public.chat_channels (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  muted boolean not null,
  updated_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
comment on table public.chat_mutes is 'A member''s choice to mute a conversation: it does not count as unread and gives no notice, except a direct mention. Private to them.';
create index chat_mutes_user_idx on public.chat_mutes (user_id);

-- Earlier channel names. Not exposed: no grants.
create table private.chat_channel_renames (
  id bigint generated always as identity primary key,
  channel_id uuid not null references public.chat_channels (id) on delete restrict,
  old_name text not null,
  new_name text not null,
  renamed_by uuid not null references public.profiles (id) on delete restrict,
  renamed_at timestamptz not null default now()
);
comment on table private.chat_channel_renames is 'Every rename of a channel, with the name it had before.';
create index chat_channel_renames_channel_idx on private.chat_channel_renames (channel_id);
create index chat_channel_renames_renamed_by_idx on private.chat_channel_renames (renamed_by);
revoke all on table private.chat_channel_renames from public, anon, authenticated, service_role;

-- How far each person has been emailed about unread mentions. Not exposed: no grants.
create table private.chat_mention_emails (
  user_id uuid primary key references public.profiles (id) on delete restrict,
  emailed_through timestamptz not null,
  emailed_at timestamptz not null default now()
);
comment on table private.chat_mention_emails is 'The newest mention each person has been emailed about. Mentions up to that moment are never emailed again.';
revoke all on table private.chat_mention_emails from public, anon, authenticated, service_role;

-- Audit: who pinned and unpinned (column names only). Saved messages and mutes are personal settings.
create trigger chat_pins_write_audit_log after insert or update or delete on public.chat_pins
  for each row execute function private.write_audit_log();

-- Access --------------------------------------------------------------------------------------------------------

create function private.chat_is_muted(_channel uuid, _user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.chat_mutes u where u.channel_id = _channel and u.user_id = _user and u.muted);
$$;
comment on function private.chat_is_muted(uuid, uuid) is 'Has this person muted this conversation?';

alter table public.chat_pins enable row level security;
alter table public.chat_pins force row level security;
alter table public.chat_saved_messages enable row level security;
alter table public.chat_saved_messages force row level security;
alter table public.chat_mutes enable row level security;
alter table public.chat_mutes force row level security;

revoke all on table public.chat_pins, public.chat_saved_messages, public.chat_mutes from public, anon, authenticated, service_role;
grant select on public.chat_pins, public.chat_saved_messages, public.chat_mutes to authenticated;

create policy "Staff read the pins of conversations they can see" on public.chat_pins
  for select to authenticated
  using (private.chat_can_see(channel_id));
create policy "Staff read their own saved messages, in conversations they can still see" on public.chat_saved_messages
  for select to authenticated
  using (user_id = (select auth.uid()) and private.chat_can_see(private.chat_message_channel(message_id)));
create policy "Staff read their own mute settings" on public.chat_mutes
  for select to authenticated
  using (user_id = (select auth.uid()) and private.is_chat_user((select auth.uid())));

-- Writes ---------------------------------------------------------------------------------------------------------

-- As before, with @channel: everyone in the conversation who has not muted it gets a notice. A direct
-- mention always does, muted or not.
create or replace function private.post_chat_message(_channel uuid, _body text, _parent uuid, _mentions uuid[], _files jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.chat_require_user();
  clean text := btrim(coalesce(_body, ''));
  files jsonb := coalesce(_files, '[]'::jsonb);
  file jsonb;
  tagged uuid[];
  everyone boolean;
  new_id uuid;
  where_label text;
  me_name text;
  link text;
begin
  if not private.chat_is_member(_channel)
    or exists (select 1 from public.chat_channels c where c.id = _channel and c.archived_at is not null) then
    raise exception 'You are not a member of this conversation.' using errcode = '42501';
  end if;
  if jsonb_typeof(files) <> 'array' or jsonb_array_length(files) > 10 then
    raise exception 'Attach up to ten files.' using errcode = '22023';
  end if;
  if clean = '' and jsonb_array_length(files) = 0 then
    raise exception 'Write a message or attach a file.' using errcode = '22023';
  end if;
  if char_length(clean) > 4000 then
    raise exception 'Use 4,000 characters or fewer.' using errcode = '22023';
  end if;
  if _parent is not null and not exists (
    select 1 from public.chat_messages m where m.id = _parent and m.channel_id = _channel and m.parent_id is null
  ) then
    raise exception 'That thread is not in this conversation.' using errcode = '22023';
  end if;

  -- Only current members can be mentioned.
  select coalesce(array_agg(distinct t), '{}') into tagged
  from unnest(coalesce(_mentions, '{}')) t
  join public.chat_members m on m.channel_id = _channel and m.user_id = t and m.left_at is null
  where t <> me;
  -- @channel as a word of its own, outside code blocks and code. Two steps: a pattern with | would
  -- match greedily, from the first code block to the last.
  everyone := regexp_replace(regexp_replace(clean, '```.*?```', '', 'g'), '`[^`\n]*`', '', 'g') ~ '(^|[^[:alnum:]_@])@channel($|[^[:alnum:]_-])';

  insert into public.chat_messages (channel_id, author_id, parent_id, body, mentions, mentions_everyone)
  values (_channel, me, _parent, clean, tagged, everyone)
  returning id into new_id;

  for file in select * from jsonb_array_elements(files) loop
    if (file ->> 'path') is null or split_part(file ->> 'path', '/', 1) <> _channel::text
      or not exists (select 1 from storage.objects o where o.bucket_id = 'chat' and o.name = file ->> 'path' and o.owner_id = me::text) then
      raise exception 'A file did not upload. Please try again.' using errcode = '22023';
    end if;
    insert into public.chat_files (message_id, storage_path, file_name, content_type, size_bytes)
    values (new_id, file ->> 'path', left(btrim(file ->> 'name'), 200), file ->> 'type', (file ->> 'size')::integer);
  end loop;

  update public.chat_members set last_read_at = now() where channel_id = _channel and user_id = me;

  if cardinality(tagged) > 0 or everyone then
    select c.name into where_label from public.chat_channels c where c.id = _channel;
    select p.full_name into me_name from public.profiles p where p.id = me;
    where_label := case when where_label is null then 'a direct message' else '#' || where_label end;
    link := '/clinic/messages/' || _channel::text || case when _parent is null then '' else '?thread=' || _parent::text end;

    insert into public.notifications (user_id, topic, title, body, link)
    select t, 'messages'::public.notification_topic, 'You were mentioned',
      coalesce(nullif(me_name, ''), 'A colleague') || ' mentioned you in ' || where_label || '.', link
    from unnest(tagged) t;

    if everyone then
      insert into public.notifications (user_id, topic, title, body, link)
      select m.user_id, 'messages'::public.notification_topic, 'You were mentioned',
        coalesce(nullif(me_name, ''), 'A colleague') || ' mentioned everyone in ' || where_label || '.', link
      from public.chat_members m
      where m.channel_id = _channel and m.left_at is null and m.user_id <> me
        and not (m.user_id = any (tagged))
        and not private.chat_is_muted(_channel, m.user_id)
        and private.is_chat_user(m.user_id);
    end if;
  end if;
  return new_id;
end;
$$;

-- Pins a message in its conversation, or unpins it. Returns whether it is now pinned.
create function private.toggle_chat_pin(_message uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.chat_require_user();
  ch uuid := private.chat_message_channel(_message);
begin
  if ch is null or not private.chat_is_member(ch)
    or exists (select 1 from public.chat_channels c where c.id = ch and c.archived_at is not null)
    or exists (select 1 from public.chat_messages m where m.id = _message and m.removed_at is not null) then
    raise exception 'Only members can pin messages in this conversation.' using errcode = '42501';
  end if;
  update public.chat_pins set unpinned_at = now(), unpinned_by = me
  where message_id = _message and unpinned_at is null;
  if found then
    return false;
  end if;
  if (select count(*) from public.chat_pins p where p.channel_id = ch and p.unpinned_at is null) >= 100 then
    raise exception 'A conversation can have up to 100 pinned messages. Unpin one first.' using errcode = '22023';
  end if;
  insert into public.chat_pins (message_id, channel_id, pinned_by)
  values (_message, ch, me)
  on conflict (message_id) do update
    set pinned_by = excluded.pinned_by, pinned_at = now(), unpinned_at = null, unpinned_by = null;
  return true;
end;
$$;

-- Saves a message for the signed-in person, or takes it off their list. Returns whether it is now saved.
create function private.toggle_chat_saved(_message uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.chat_require_user();
  saved boolean;
begin
  if not coalesce(private.chat_can_see(private.chat_message_channel(_message)), false)
    or exists (select 1 from public.chat_messages m where m.id = _message and m.removed_at is not null) then
    raise exception 'That message cannot be saved.' using errcode = '42501';
  end if;
  insert into public.chat_saved_messages (user_id, message_id)
  values (me, _message)
  on conflict (user_id, message_id) do update
    set removed_at = case when public.chat_saved_messages.removed_at is null then now() else null end,
        saved_at = case when public.chat_saved_messages.removed_at is null then public.chat_saved_messages.saved_at else now() end
  returning removed_at is null into saved;
  return saved;
end;
$$;

-- A member mutes or unmutes a conversation for themselves.
create function private.set_chat_muted(_channel uuid, _muted boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.chat_require_user();
begin
  if not private.chat_is_member(_channel) then
    raise exception 'You are not a member of this conversation.' using errcode = '42501';
  end if;
  insert into public.chat_mutes (channel_id, user_id, muted)
  values (_channel, me, coalesce(_muted, false))
  on conflict (channel_id, user_id) do update set muted = excluded.muted, updated_at = now();
end;
$$;

-- Marks every conversation the signed-in person is in as read.
create function private.mark_all_chat_read()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.chat_require_user();
begin
  update public.chat_members m set last_read_at = now()
  where m.user_id = me and m.left_at is null
    and exists (select 1 from public.chat_messages x where x.channel_id = m.channel_id and x.created_at > m.last_read_at);
end;
$$;

-- The maker of a private channel, or an admin who is in it, takes someone out of it. In an open
-- channel people leave themselves. The membership row and every message are kept.
create function private.remove_chat_member(_channel uuid, _user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.chat_require_user();
begin
  if not private.chat_is_member(_channel)
    or not exists (select 1 from public.chat_channels c where c.id = _channel and c.kind = 'channel' and c.archived_at is null) then
    raise exception 'Only members of a channel can change who is in it.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.chat_channels c where c.id = _channel and c.is_private) then
    raise exception 'People can be removed only from a private channel. In an open channel, people leave themselves.' using errcode = '22023';
  end if;
  if not (exists (select 1 from public.chat_channels c where c.id = _channel and c.created_by = me) or private.has_role('admin')) then
    raise exception 'Only the person who made the channel, or an admin, can remove people.' using errcode = '42501';
  end if;
  if _user is null or _user = me then
    raise exception 'To leave the channel yourself, use Leave.' using errcode = '22023';
  end if;
  update public.chat_members set left_at = now()
  where channel_id = _channel and user_id = _user and left_at is null;
  if not found then
    raise exception 'They are not in this channel.' using errcode = '22023';
  end if;
end;
$$;

-- The maker of a channel, or an admin who is in it, renames it. The earlier name is kept.
create function private.rename_chat_channel(_channel uuid, _name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.chat_require_user();
  clean text := lower(btrim(coalesce(_name, '')));
  ch public.chat_channels;
begin
  select * into ch from public.chat_channels c where c.id = _channel and c.kind = 'channel' and c.archived_at is null;
  if not found or not private.chat_is_member(_channel) then
    raise exception 'Only members of a channel can change it.' using errcode = '42501';
  end if;
  if not (ch.created_by = me or private.has_role('admin')) then
    raise exception 'Only the person who made the channel, or an admin, can rename it.' using errcode = '42501';
  end if;
  clean := regexp_replace(regexp_replace(clean, '[^a-z0-9-]+', '-', 'g'), '^-+|-+$', '', 'g');
  if clean !~ '^[a-z0-9][a-z0-9-]{0,39}$' then
    raise exception 'Use letters, numbers and dashes for the name, up to 40.' using errcode = '22023';
  end if;
  if clean = ch.name then
    return;
  end if;
  if not ch.is_private
    and exists (select 1 from public.chat_channels c where c.kind = 'channel' and not c.is_private and c.name = clean and c.archived_at is null and c.id <> _channel) then
    raise exception 'There is already a channel called %.', clean using errcode = '23505';
  end if;
  insert into private.chat_channel_renames (channel_id, old_name, new_name, renamed_by) values (_channel, ch.name, clean, me);
  update public.chat_channels set name = clean where id = _channel;
end;
$$;

-- The signed-in person's conversations, as before, and whether they have muted each one.
drop function public.my_chat_conversations();
drop function private.my_chat_conversations();

create function private.my_chat_conversations()
returns table (
  channel_id uuid,
  kind text,
  name text,
  topic text,
  is_private boolean,
  people text,
  unread integer,
  last_message_at timestamptz,
  muted boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.kind, c.name, c.topic, c.is_private,
    case when c.kind = 'dm' then (
      select string_agg(p.full_name, ', ' order by p.full_name)
      from public.chat_members o join public.profiles p on p.id = o.user_id
      where o.channel_id = c.id and o.user_id <> (select auth.uid())
    ) end,
    (select count(*)::integer from public.chat_messages x
      where x.channel_id = c.id and x.parent_id is null and x.removed_at is null
        and x.author_id <> (select auth.uid()) and x.created_at > m.last_read_at),
    (select max(x.created_at) from public.chat_messages x where x.channel_id = c.id),
    private.chat_is_muted(c.id, (select auth.uid()))
  from public.chat_members m
  join public.chat_channels c on c.id = m.channel_id
  where m.user_id = (select auth.uid()) and m.left_at is null and c.archived_at is null
    and private.is_chat_user((select auth.uid()));
$$;

-- Mention emails ----------------------------------------------------------------------------------------------------

-- For the daily job: each staff member with mentions unread for over an hour (and no more than a week)
-- that they have not been emailed about, with how many and where. Never the text.
create function private.chat_mentions_to_email()
returns table (user_id uuid, email text, full_name text, mentions integer, conversations text[], through timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with due as (
    select m.user_id, x.channel_id, x.created_at
    from public.chat_members m
    join public.chat_channels c on c.id = m.channel_id and c.archived_at is null
    join public.chat_messages x on x.channel_id = m.channel_id
    left join private.chat_mention_emails e on e.user_id = m.user_id
    where m.left_at is null
      and x.removed_at is null
      and x.author_id <> m.user_id
      and x.created_at > m.last_read_at
      and x.created_at > coalesce(e.emailed_through, '-infinity'::timestamptz)
      and x.created_at <= now() - interval '1 hour'
      and x.created_at > now() - interval '7 days'
      and (m.user_id = any (x.mentions) or (x.mentions_everyone and not private.chat_is_muted(m.channel_id, m.user_id)))
      and private.is_chat_user(m.user_id)
  ), labelled as (
    select d.user_id, d.created_at,
      case when c.kind = 'channel' then '#' || c.name
        else 'Direct message with ' || coalesce((
          select string_agg(p.full_name, ', ' order by p.full_name)
          from public.chat_members o join public.profiles p on p.id = o.user_id
          where o.channel_id = c.id and o.user_id <> d.user_id and o.left_at is null
        ), 'colleagues') end as label
    from due d
    join public.chat_channels c on c.id = d.channel_id
  )
  select l.user_id, p.email, p.full_name, count(*)::integer, array_agg(distinct l.label order by l.label), max(l.created_at)
  from labelled l
  join public.profiles p on p.id = l.user_id
  group by l.user_id, p.email, p.full_name;
$$;

-- Records that a person was emailed about their mentions up to this moment, so none is emailed twice.
create function private.record_chat_mention_email(_user uuid, _through timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if _user is null or _through is null or _through > now() then
    raise exception 'That is not a sent mention email.' using errcode = '22023';
  end if;
  perform set_config('app.system_actor', 'mention-emails', true);
  insert into private.chat_mention_emails (user_id, emailed_through, emailed_at)
  values (_user, _through, now())
  on conflict (user_id) do update
    set emailed_through = greatest(private.chat_mention_emails.emailed_through, excluded.emailed_through), emailed_at = now();
  perform set_config('app.system_actor', '', true);
end;
$$;

-- Wrappers for the API, run as the caller. ------------------------------------------------------------------------

create function public.toggle_chat_pin(_message uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select private.toggle_chat_pin(_message); $$;
create function public.toggle_chat_saved(_message uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select private.toggle_chat_saved(_message); $$;
create function public.set_chat_muted(_channel uuid, _muted boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.set_chat_muted(_channel, _muted); $$;
create function public.mark_all_chat_read()
returns void language sql security invoker set search_path = ''
as $$ select private.mark_all_chat_read(); $$;
create function public.remove_chat_member(_channel uuid, _user uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.remove_chat_member(_channel, _user); $$;
create function public.rename_chat_channel(_channel uuid, _name text)
returns void language sql security invoker set search_path = ''
as $$ select private.rename_chat_channel(_channel, _name); $$;
create function public.my_chat_conversations()
returns table (channel_id uuid, kind text, name text, topic text, is_private boolean, people text, unread integer, last_message_at timestamptz, muted boolean)
language sql security invoker set search_path = ''
as $$ select * from private.my_chat_conversations(); $$;
create function public.chat_mentions_to_email()
returns table (user_id uuid, email text, full_name text, mentions integer, conversations text[], through timestamptz)
language sql security invoker set search_path = ''
as $$ select * from private.chat_mentions_to_email(); $$;
create function public.record_chat_mention_email(_user uuid, _through timestamptz)
returns void language sql security invoker set search_path = ''
as $$ select private.record_chat_mention_email(_user, _through); $$;

revoke all on function
  private.chat_is_muted(uuid, uuid),
  private.toggle_chat_pin(uuid), public.toggle_chat_pin(uuid),
  private.toggle_chat_saved(uuid), public.toggle_chat_saved(uuid),
  private.set_chat_muted(uuid, boolean), public.set_chat_muted(uuid, boolean),
  private.mark_all_chat_read(), public.mark_all_chat_read(),
  private.remove_chat_member(uuid, uuid), public.remove_chat_member(uuid, uuid),
  private.rename_chat_channel(uuid, text), public.rename_chat_channel(uuid, text),
  private.my_chat_conversations(), public.my_chat_conversations(),
  private.chat_mentions_to_email(), public.chat_mentions_to_email(),
  private.record_chat_mention_email(uuid, timestamptz), public.record_chat_mention_email(uuid, timestamptz)
  from public, anon, authenticated, service_role;

grant execute on function
  private.toggle_chat_pin(uuid), public.toggle_chat_pin(uuid),
  private.toggle_chat_saved(uuid), public.toggle_chat_saved(uuid),
  private.set_chat_muted(uuid, boolean), public.set_chat_muted(uuid, boolean),
  private.mark_all_chat_read(), public.mark_all_chat_read(),
  private.remove_chat_member(uuid, uuid), public.remove_chat_member(uuid, uuid),
  private.rename_chat_channel(uuid, text), public.rename_chat_channel(uuid, text),
  private.my_chat_conversations(), public.my_chat_conversations()
  to authenticated;

-- Only the daily job, on the server, reads who has mentions waiting and records what it emailed.
grant execute on function
  private.chat_mentions_to_email(), public.chat_mentions_to_email(),
  private.record_chat_mention_email(uuid, timestamptz), public.record_chat_mention_email(uuid, timestamptz)
  to service_role;
