-- The inbox: Junk, who is handling a conversation, and who reads social media messages
-- (Dr Schoeman, 1 January 2027).
--
--   Junk takes a whole conversation (one GoHighLevel contact, patient or not) out of the inbox and its
--   unread count, until a PA or admin moves it back. A contact who is not a patient stays there when they
--   write again. A patient does not: what they write may be urgent, so their conversation returns to the
--   inbox by itself. This replaces "dismissed". Nothing is deleted, here or in GoHighLevel.
--   Handled by names the team member looking after a conversation.
--   PAs and admins set both, through functions; everyone who can read the conversation sees them.
--   Facebook and Instagram messages are read only by someone who is both a doctor and an admin.

-- Who reads social media messages ------------------------------------------------------------------

create function private.reads_social_messages()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('doctor') and private.has_role('admin');
$$;
comment on function private.reads_social_messages() is 'May the signed-in person read Facebook and Instagram messages? Only someone who is both a doctor and an admin (Dr Schoeman, January 2027).';

drop policy "Staff who can open the record read a patient's messages, and PAs and admins read unmatched ones" on public.patient_messages;
create policy "Staff read messages they may open, and few read social ones" on public.patient_messages
  for select to authenticated
  using (
    (channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
    and (
      (patient_id is not null and private.in_scope(patient_id))
      or (patient_id is null and ((select private.has_role('pa')) or (select private.has_role('admin'))))
    )
  );

-- The state of a conversation ------------------------------------------------------------------------

-- Every message keeps its GoHighLevel contact, so one row a contact covers patients and everyone else,
-- and who is handling it stays when a contact becomes a patient.
create table public.conversation_states (
  id uuid primary key default gen_random_uuid(),
  ghl_contact_id text not null unique check (char_length(ghl_contact_id) between 1 and 100),
  junked_at timestamptz,
  junked_by uuid references public.profiles (id) on delete restrict,
  handled_by uuid references public.profiles (id) on delete restrict,
  updated_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversation_states_junked_by_needs_time check (junked_by is null or junked_at is not null)
);
comment on table public.conversation_states is 'Whether an inbox conversation is in Junk, and who is handling it. One row a GoHighLevel contact, written through functions only. Each change is in the activity log with who made it.';
comment on column public.conversation_states.junked_by is 'Who moved it to Junk. Empty for contacts dismissed before January 2027, whose dismissal is in the activity log.';
comment on column public.conversation_states.updated_by is 'Who made the last change. Empty when a background job did.';
create index conversation_states_junked_by_idx on public.conversation_states (junked_by);
create index conversation_states_handled_by_idx on public.conversation_states (handled_by);
create index conversation_states_updated_by_idx on public.conversation_states (updated_by);
create trigger conversation_states_set_updated_at before update on public.conversation_states
  for each row execute function private.set_updated_at();
create trigger conversation_states_write_audit_log after insert or update or delete on public.conversation_states
  for each row execute function private.write_audit_log();

-- Contacts dismissed until now move to Junk. Their messages' own mark is cleared, so there is one answer.
insert into public.conversation_states (ghl_contact_id, junked_at)
select m.ghl_contact_id, max(m.archived_at)
from public.patient_messages m
where m.patient_id is null
group by m.ghl_contact_id
having bool_and(m.archived_at is not null);
update public.patient_messages set archived_at = null where archived_at is not null;
comment on column public.patient_messages.archived_at is 'No longer set: a conversation is taken out of the inbox through conversation_states.';

drop index public.patient_messages_unmatched_idx;
create index patient_messages_contact_idx on public.patient_messages (ghl_contact_id, sent_at desc);

-- Can the signed-in person read anything in this contact's conversation? The same rule as the policy
-- on patient_messages, so a conversation held only on social media is not revealed by its state.
create function private.can_read_conversation(_contact text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.patient_messages m
    where m.ghl_contact_id = _contact
      and (m.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
      and (
        (m.patient_id is not null and private.in_scope(m.patient_id))
        or (m.patient_id is null and ((select private.has_role('pa')) or (select private.has_role('admin'))))
      )
  );
$$;
comment on function private.can_read_conversation(text) is 'Can the signed-in person read at least one message of this GoHighLevel contact''s conversation?';

alter table public.conversation_states enable row level security;
alter table public.conversation_states force row level security;
revoke all on table public.conversation_states from public, anon, authenticated, service_role;
grant select on public.conversation_states to authenticated;
create policy "People who can read a conversation see its state" on public.conversation_states
  for select to authenticated
  using (private.can_read_conversation(ghl_contact_id));

-- Changing it: PAs and admins --------------------------------------------------------------------------

create function private.set_conversation_junk(_contact text, _junk boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if not ((select private.has_role('pa')) or (select private.has_role('admin'))) or not private.can_read_conversation(_contact) then
    raise exception 'Only PAs and admins can move a conversation to or from Junk.' using errcode = '42501';
  end if;
  if _junk is null then
    raise exception 'Say whether the conversation is junk.' using errcode = '22023';
  end if;
  insert into public.conversation_states as s (ghl_contact_id, junked_at, junked_by, updated_by)
  values (_contact, case when _junk then now() end, case when _junk then me end, me)
  on conflict (ghl_contact_id) do update
    set junked_at = excluded.junked_at, junked_by = excluded.junked_by, updated_by = excluded.updated_by
    -- Pressed twice, the first person and time stand.
    where (s.junked_at is not null) <> _junk;
end;
$$;
comment on function private.set_conversation_junk(text, boolean) is 'A PA or admin moves a conversation they can read to Junk, or back to the inbox.';

create function private.set_conversation_handler(_contact text, _staff uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if not ((select private.has_role('pa')) or (select private.has_role('admin'))) or not private.can_read_conversation(_contact) then
    raise exception 'Only PAs and admins can say who is handling a conversation.' using errcode = '42501';
  end if;
  if _staff is not null and not exists (
    select 1
    from public.profiles p
    join public.staff_profiles s on s.user_id = p.id
    where p.id = _staff and p.status <> 'suspended' and s.active and s.archived_at is null
  ) then
    raise exception 'Choose a current member of the team.' using errcode = '22023';
  end if;
  insert into public.conversation_states as s (ghl_contact_id, handled_by, updated_by)
  values (_contact, _staff, me)
  on conflict (ghl_contact_id) do update
    set handled_by = excluded.handled_by, updated_by = excluded.updated_by
    where s.handled_by is distinct from excluded.handled_by;
end;
$$;
comment on function private.set_conversation_handler(text, uuid) is 'A PA or admin says which current team member is handling a conversation they can read, or nobody.';

-- Someone in Junk who becomes a patient comes out of it, as a dismissed contact did: a patient's
-- messages are never hidden by a choice made before the clinic knew who they were.
create function private.conversation_leaves_junk()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.ghl_contact_id is not distinct from old.ghl_contact_id then
      return null;
    end if;
  end if;
  update public.conversation_states
  set junked_at = null, junked_by = null, updated_by = (select auth.uid())
  where ghl_contact_id = new.ghl_contact_id and junked_at is not null;
  return null;
end;
$$;
comment on function private.conversation_leaves_junk() is 'Trigger: a contact linked to a patient leaves Junk.';
create trigger patient_profiles_leave_junk after insert or update of ghl_contact_id on public.patient_profiles
  for each row execute function private.conversation_leaves_junk();

-- A patient in Junk who writes or calls again is back in the inbox, for the whole team. Older messages the history
-- import brings in later do not count; the day's margin is for messages that reach Clinic Hub late.
create function private.patient_writes_from_junk()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversation_states
  set junked_at = null, junked_by = null, updated_by = null
  where ghl_contact_id = new.ghl_contact_id and junked_at < new.sent_at + interval '1 day';
  return null;
end;
$$;
comment on function private.patient_writes_from_junk() is 'Trigger: a new message from a patient brings their conversation back from Junk.';
create trigger patient_messages_leave_junk after insert on public.patient_messages
  for each row when (new.patient_id is not null and new.direction = 'inbound')
  execute function private.patient_writes_from_junk();

-- Linking a sender to a patient, as before, and only by someone who can read what they wrote.
create or replace function private.link_unmatched_contact(_contact text, _patient uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_contact text;
begin
  if not ((select private.has_role('pa')) or (select private.has_role('admin'))) or not private.in_scope(_patient) then
    raise exception 'Only PAs and admins can link messages to a patient.' using errcode = '42501';
  end if;
  -- One answer for a sender who is unknown, already linked, or whose messages this person may not read.
  if not private.can_read_conversation(_contact)
    or not exists (select 1 from public.patient_messages m where m.ghl_contact_id = _contact and m.patient_id is null) then
    raise exception 'Those messages could not be found, or have already been linked.' using errcode = '22023';
  end if;
  select p.ghl_contact_id into current_contact from public.patient_profiles p where p.id = _patient and p.archived_at is null;
  if not found then
    raise exception 'That patient could not be found.' using errcode = '22023';
  end if;
  if current_contact is not null and current_contact <> _contact then
    raise exception 'That patient is already linked to another GoHighLevel contact.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patient_profiles p where p.ghl_contact_id = _contact and p.id <> _patient) then
    raise exception 'That sender is already linked to another patient.' using errcode = '22023';
  end if;
  update public.patient_profiles set ghl_contact_id = _contact where id = _patient and ghl_contact_id is null;
  update public.patient_messages set patient_id = _patient, sender_label = null, archived_at = null
  where ghl_contact_id = _contact and patient_id is null;
end;
$$;

-- The inbox ------------------------------------------------------------------------------------------------

-- Patients with messages, newest first: the inbox, or Junk. Social messages count for nobody who may
-- not read them: not in the preview, the time or the unread count. Only the last 30 days count as unread,
-- so the imported years of history are not unread for everyone.
create function private.patient_conversations(_junk boolean)
returns table (
  patient_id uuid,
  ghl_contact_id text,
  patient_name text,
  clinic_ref text,
  last_at timestamptz,
  last_channel text,
  last_direction text,
  preview text,
  unread integer,
  handled_by_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with latest as (
    select distinct on (m.patient_id) m.patient_id, m.ghl_contact_id, m.sent_at, m.channel, m.direction,
      coalesce(nullif(left(regexp_replace(m.body, '\s+', ' ', 'g'), 140), ''), m.subject, case when m.channel = 'call' then 'Phone call' end, '') as preview
    from public.patient_messages m
    where m.patient_id is not null
      and (m.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
    order by m.patient_id, m.sent_at desc
  )
  select l.patient_id, l.ghl_contact_id, p.first_name || ' ' || p.last_name, p.clinic_ref, l.sent_at, l.channel, l.direction, l.preview,
    (select count(*)::integer from public.patient_messages x
      where x.patient_id = l.patient_id and x.direction = 'inbound' and x.channel <> 'call'
        and (x.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
        and x.sent_at > now() - interval '30 days'
        and x.sent_at > coalesce((select r.read_at from public.patient_message_reads r
                                  where r.patient_id = l.patient_id and r.user_id = (select auth.uid())), '-infinity'::timestamptz)),
    h.full_name
  from latest l
  join public.patient_profiles p on p.id = l.patient_id
  left join public.conversation_states s on s.ghl_contact_id = l.ghl_contact_id
  left join public.profiles h on h.id = s.handled_by
  where private.in_scope(l.patient_id) and (s.junked_at is not null) = _junk
  order by l.sent_at desc
  limit 300;
$$;
comment on function private.patient_conversations(boolean) is 'Patients'' conversations the signed-in person can open, in the inbox or in Junk, with what is unread for them.';

-- Contacts who are not patients, for PAs and admins. Only the last 30 days count as unread, so the
-- imported history is not thousands of unread conversations.
create function private.contact_conversations(_junk boolean)
returns table (
  ghl_contact_id text,
  label text,
  last_at timestamptz,
  last_channel text,
  last_direction text,
  preview text,
  unread integer,
  handled_by_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  with latest as (
    select distinct on (m.ghl_contact_id) m.ghl_contact_id, m.sent_at, m.channel, m.direction,
      coalesce(nullif(left(regexp_replace(m.body, '\s+', ' ', 'g'), 140), ''), m.subject, case when m.channel = 'call' then 'Phone call' end, '') as preview
    from public.patient_messages m
    where m.patient_id is null
      and ((select private.has_role('pa')) or (select private.has_role('admin')))
      and (m.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
    order by m.ghl_contact_id, m.sent_at desc
  )
  select l.ghl_contact_id,
    coalesce((select x.sender_label from public.patient_messages x
      where x.ghl_contact_id = l.ghl_contact_id and x.patient_id is null and x.sender_label is not null
        and (x.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
      order by x.sent_at desc limit 1), 'Unknown contact'),
    l.sent_at, l.channel, l.direction, l.preview,
    (select count(*)::integer from public.patient_messages x
      where x.ghl_contact_id = l.ghl_contact_id and x.patient_id is null and x.direction = 'inbound' and x.channel <> 'call'
        and (x.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
        and x.sent_at > now() - interval '30 days'
        and x.sent_at > coalesce((select r.read_at from public.contact_message_reads r
                                  where r.ghl_contact_id = l.ghl_contact_id and r.user_id = (select auth.uid())), '-infinity'::timestamptz)),
    h.full_name
  from latest l
  left join public.conversation_states s on s.ghl_contact_id = l.ghl_contact_id
  left join public.profiles h on h.id = s.handled_by
  where (s.junked_at is not null) = _junk
  order by l.sent_at desc
  limit 300;
$$;
comment on function private.contact_conversations(boolean) is 'For PAs and admins: conversations with GoHighLevel contacts who are not patients, in the inbox or in Junk.';

-- For the sidebar: as before, without Junk, and without social messages for those who may not read them.
create or replace function private.contact_unread_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select private.has_role('pa')) or (select private.has_role('admin')) then
    (select count(distinct m.ghl_contact_id)::integer
     from public.patient_messages m
     left join public.contact_message_reads r on r.ghl_contact_id = m.ghl_contact_id and r.user_id = (select auth.uid())
     where m.patient_id is null and m.direction = 'inbound' and m.channel <> 'call'
       and (m.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
       and m.sent_at > now() - interval '30 days'
       and m.sent_at > coalesce(r.read_at, '-infinity'::timestamptz)
       and not exists (select 1 from public.conversation_states s where s.ghl_contact_id = m.ghl_contact_id and s.junked_at is not null))
  else 0 end;
$$;

-- The functions these replace keep working, on the same rules, until the app that calls them is gone.
create or replace function private.patient_message_inbox()
returns table (
  patient_id uuid,
  patient_name text,
  clinic_ref text,
  last_at timestamptz,
  last_channel text,
  last_direction text,
  preview text,
  unread integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.patient_id, c.patient_name, c.clinic_ref, c.last_at, c.last_channel, c.last_direction, c.preview, c.unread
  from private.patient_conversations(false) c
  order by c.last_at desc;
$$;
create or replace function private.dismiss_unmatched_contact(_contact text)
returns void
language sql
security definer
set search_path = ''
as $$ select private.set_conversation_junk(_contact, true); $$;
create or replace function private.restore_dismissed_contact(_contact text)
returns void
language sql
security definer
set search_path = ''
as $$ select private.set_conversation_junk(_contact, false); $$;

-- Wrappers ------------------------------------------------------------------------------------------------

create function public.set_conversation_junk(_contact text, _junk boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.set_conversation_junk(_contact, _junk); $$;
create function public.set_conversation_handler(_contact text, _staff uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.set_conversation_handler(_contact, _staff); $$;
create function public.patient_conversations(_junk boolean)
returns table (patient_id uuid, ghl_contact_id text, patient_name text, clinic_ref text, last_at timestamptz, last_channel text, last_direction text, preview text, unread integer, handled_by_name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.patient_conversations(_junk); $$;
create function public.contact_conversations(_junk boolean)
returns table (ghl_contact_id text, label text, last_at timestamptz, last_channel text, last_direction text, preview text, unread integer, handled_by_name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.contact_conversations(_junk); $$;

revoke all on function
  private.reads_social_messages(),
  private.can_read_conversation(text),
  private.conversation_leaves_junk(),
  private.patient_writes_from_junk(),
  private.set_conversation_junk(text, boolean), public.set_conversation_junk(text, boolean),
  private.set_conversation_handler(text, uuid), public.set_conversation_handler(text, uuid),
  private.patient_conversations(boolean), public.patient_conversations(boolean),
  private.contact_conversations(boolean), public.contact_conversations(boolean)
  from public, anon, authenticated;
grant execute on function
  private.reads_social_messages(),
  private.can_read_conversation(text),
  private.set_conversation_junk(text, boolean), public.set_conversation_junk(text, boolean),
  private.set_conversation_handler(text, uuid), public.set_conversation_handler(text, uuid),
  private.patient_conversations(boolean), public.patient_conversations(boolean),
  private.contact_conversations(boolean), public.contact_conversations(boolean)
  to authenticated;
