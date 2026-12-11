-- Clinic Hub on the phone: notifications pushed to a team member's phone or computer when there is
-- something new for them (a team message, tomorrow's list), so they need not keep the tab open
-- (Dr Schoeman, 11 December 2026). The push itself carries nothing: the device asks Clinic Hub what is
-- new once it arrives, so no detail passes through Apple's, Google's or Mozilla's push services.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);
comment on table public.push_subscriptions is 'A device that asked for push notifications. The address the push service gave it; no keys are needed, as pushes carry no content.';
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated, service_role;
grant select, delete on public.push_subscriptions to authenticated;
grant insert (endpoint) on public.push_subscriptions to authenticated;
-- The server sends the pushes and forgets devices the push service no longer knows.
grant select, delete on public.push_subscriptions to service_role;
grant update (last_sent_at) on public.push_subscriptions to service_role;

create policy "People see their own devices" on public.push_subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Active staff add a device of their own" on public.push_subscriptions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and ((select private.is_clinical_staff()) or (select private.has_role('admin')))
    -- Ten devices a person at most.
    and (select count(*) from public.push_subscriptions s where s.user_id = (select auth.uid())) < 10
  );
create policy "People remove their own devices" on public.push_subscriptions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Who should hear about a new message in a conversation: its other active members who have not muted
-- it. For the server only, after a message is posted, so nobody can learn who muted what.
create function private.chat_push_recipients(_channel uuid, _sender uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id
  from public.chat_members m
  join public.profiles p on p.id = m.user_id and p.status = 'active'
  where m.channel_id = _channel
    and m.left_at is null
    and m.user_id <> _sender
    and exists (select 1 from public.chat_members me where me.channel_id = _channel and me.user_id = _sender and me.left_at is null)
    and not exists (select 1 from public.chat_mutes x where x.channel_id = _channel and x.user_id = m.user_id and x.muted);
$$;
create function public.chat_push_recipients(_channel uuid, _sender uuid)
returns setof uuid language sql stable security invoker set search_path = ''
as $$ select * from private.chat_push_recipients(_channel, _sender); $$;
revoke all on function private.chat_push_recipients(uuid, uuid), public.chat_push_recipients(uuid, uuid) from public, anon, authenticated;
grant execute on function private.chat_push_recipients(uuid, uuid), public.chat_push_recipients(uuid, uuid) to service_role;
