-- Emails the clinic sent were stored as received. GoHighLevel keeps an email's direction on the email
-- itself, and Clinic Hub read only the message around it, taking a blank as received: newsletters and
-- reminders then counted as unread mail from hundreds of people. New emails are now stored the right way
-- round, and those already here are checked against GoHighLevel a few at a time while the team uses
-- Clinic Hub. Nothing is guessed from a subject: an email GoHighLevel no longer has stays as it is.

alter table public.patient_messages add column direction_checked_at timestamptz;
comment on column public.patient_messages.direction_checked_at is 'For an email stored as received: when its direction was confirmed with GoHighLevel. Empty until then. Server only.';
create index patient_messages_direction_unchecked_idx on public.patient_messages (sent_at desc)
  where channel = 'email' and direction = 'inbound' and direction_checked_at is null and ghl_conversation_id is not null;

create table private.ghl_direction_check (
  id boolean primary key default true check (id),
  started_at timestamptz not null
);
revoke all on table private.ghl_direction_check from public, anon, authenticated, service_role;
insert into private.ghl_direction_check (id, started_at) values (true, '-infinity');

-- The conversations with emails still to check, newest first, and those emails' GoHighLevel ids. One run at
-- a time for the whole clinic: nothing if another started in the last minute.
create function private.claim_emails_to_check(_limit integer)
returns table (conversation text, message_ids text[])
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.ghl_direction_check c set started_at = now() where c.id and c.started_at < now() - interval '60 seconds';
  if not found then
    return;
  end if;
  return query
    select m.ghl_conversation_id, array_agg(m.ghl_message_id order by m.sent_at desc)
    from public.patient_messages m
    where m.channel = 'email' and m.direction = 'inbound' and m.direction_checked_at is null and m.ghl_conversation_id is not null
    group by m.ghl_conversation_id
    order by max(m.sent_at) desc
    limit least(greatest(coalesce(_limit, 0), 0), 500);
end;
$$;
comment on function private.claim_emails_to_check(integer) is 'For the server: emails stored as received whose direction is not yet confirmed with GoHighLevel, by conversation.';

-- Notes what GoHighLevel says: [{"id": "...", "direction": "outbound"}]. A null direction means GoHighLevel
-- could not say, so the email stays as received and is not asked about again. Only ever corrects an email
-- stored as received. Returns how many changed to sent.
create function private.confirm_email_directions(_messages jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  if jsonb_typeof(coalesce(_messages, '[]'::jsonb)) <> 'array' then
    raise exception 'That is not a list of messages.' using errcode = '22023';
  end if;
  perform set_config('app.system_actor', 'ghl-sync', true);
  with said as (
    select distinct on (i ->> 'id') i ->> 'id' as id, i ->> 'direction' as direction
    from jsonb_array_elements(coalesce(_messages, '[]'::jsonb)) i
    where i ->> 'id' is not null
  ), done as (
    update public.patient_messages m
    set direction = case when s.direction = 'outbound' then 'outbound' else m.direction end, direction_checked_at = now()
    from said s
    where m.ghl_message_id = s.id and m.channel = 'email' and m.direction = 'inbound' and m.direction_checked_at is null
    returning m.direction
  )
  select count(*)::integer into changed from done where direction = 'outbound';
  return changed;
end;
$$;
comment on function private.confirm_email_directions(jsonb) is 'For the server: records each email''s direction as GoHighLevel gives it, correcting those wrongly stored as received.';

create function public.claim_emails_to_check(_limit integer)
returns table (conversation text, message_ids text[]) language sql security invoker set search_path = ''
as $$ select * from private.claim_emails_to_check(_limit); $$;
create function public.confirm_email_directions(_messages jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select private.confirm_email_directions(_messages); $$;
revoke all on function
  private.claim_emails_to_check(integer), public.claim_emails_to_check(integer),
  private.confirm_email_directions(jsonb), public.confirm_email_directions(jsonb)
  from public, anon, authenticated;
grant execute on function
  private.claim_emails_to_check(integer), public.claim_emails_to_check(integer),
  private.confirm_email_directions(jsonb), public.confirm_email_directions(jsonb)
  to service_role;
