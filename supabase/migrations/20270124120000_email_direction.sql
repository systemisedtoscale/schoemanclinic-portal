-- Every email in a thread, each the right way round. GoHighLevel keeps an email thread as one message in
-- the conversation, with the emails inside it. Clinic Hub read only the first of them and took a blank
-- direction as received, so newsletters and reminders the clinic sent counted as unread, and a patient's
-- reply further down a thread could be missing. Each email is now stored by itself, under its own id. Those
-- already here are checked against GoHighLevel a few at a time while the team uses Clinic Hub. Nothing is
-- guessed: an email changes direction only when GoHighLevel says so for that very email, and no stored
-- text is ever replaced.

alter table public.patient_messages add column direction_checked_at timestamptz;
comment on column public.patient_messages.direction_checked_at is 'For an email: when it, and any thread it stands for, was checked with GoHighLevel. Empty until then. Server only.';
create index patient_messages_email_unchecked_idx on public.patient_messages (sent_at desc)
  where channel = 'email' and direction_checked_at is null and ghl_conversation_id is not null;

create table private.ghl_direction_check (
  id boolean primary key default true check (id),
  started_at timestamptz not null
);
revoke all on table private.ghl_direction_check from public, anon, authenticated, service_role;
insert into private.ghl_direction_check (id, started_at) values (true, '-infinity');

-- The conversations with emails still to check, newest first, and those emails' GoHighLevel ids. One run at
-- a time for the whole clinic: nothing if another started in the last minute.
create function private.claim_emails_to_check(_limit integer)
returns table (contact text, conversation text, message_ids text[])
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
    select m.ghl_contact_id, m.ghl_conversation_id, array_agg(m.ghl_message_id order by m.sent_at desc)
    from public.patient_messages m
    where m.channel = 'email' and m.direction_checked_at is null and m.ghl_conversation_id is not null
    group by m.ghl_contact_id, m.ghl_conversation_id
    order by max(m.sent_at) desc
    limit least(greatest(coalesce(_limit, 0), 0), 500);
end;
$$;
comment on function private.claim_emails_to_check(integer) is 'For the server: emails not yet checked with GoHighLevel, by conversation.';

-- Notes what GoHighLevel says of single emails: [{"id": "...", "direction": "outbound"}]. A null direction
-- means it could not say, so the email stays as it is and is not asked about again. An email sent from
-- Clinic Hub is always sent. Returns how many changed.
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
  ), due as (
    select m.id, m.direction as was,
      case when s.direction in ('inbound', 'outbound') and m.sent_by is null then s.direction else m.direction end as now_is
    from said s join public.patient_messages m on m.ghl_message_id = s.id
    where m.channel = 'email' and m.direction_checked_at is null
  ), done as (
    update public.patient_messages m set direction = d.now_is, direction_checked_at = now()
    from due d where m.id = d.id
    returning d.was <> d.now_is as differs
  )
  select count(*) filter (where differs)::integer into changed from done;
  return changed;
end;
$$;
comment on function private.confirm_email_directions(jsonb) is 'For the server: records each email''s direction as GoHighLevel gives it.';

-- Stores a whole thread, one row an email. Emails copied before this stood under the thread's own id: that
-- row becomes the email whose text it holds. If none has its text it is left exactly as it is. Returns how
-- many emails were new.
create function private.store_ghl_email_thread(_contact text, _thread text, _emails jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  old public.patient_messages;
  same jsonb;
  added integer;
  fresh text[];
  since timestamptz;
begin
  if jsonb_typeof(coalesce(_emails, '[]'::jsonb)) <> 'array' then
    raise exception 'That is not a list of emails.' using errcode = '22023';
  end if;
  perform set_config('app.system_actor', 'ghl-sync', true);
  select * into old from public.patient_messages m
  where m.ghl_message_id = _thread and m.ghl_contact_id = _contact and m.channel = 'email' for update;
  if found and not exists (select 1 from jsonb_array_elements(_emails) e where e ->> 'id' = _thread) then
    select e into same from jsonb_array_elements(_emails) e
    where old.body <> '' and left(coalesce(e ->> 'body', ''), 50000) = old.body and e ->> 'direction' in ('inbound', 'outbound')
    order by exists (select 1 from public.patient_messages x where x.ghl_message_id = e ->> 'id'), (e ->> 'sent_at')::timestamptz
    limit 1;
    if same is not null then
      update public.patient_messages m
      set direction = case when m.sent_by is null then same ->> 'direction' else m.direction end,
        -- Already stored under its own id (sent from Clinic Hub): the older copy keeps the thread's id.
        ghl_message_id = case when exists (select 1 from public.patient_messages x where x.ghl_message_id = same ->> 'id') then m.ghl_message_id else left(same ->> 'id', 100) end,
        sent_at = coalesce((same ->> 'sent_at')::timestamptz, m.sent_at),
        direction_checked_at = now()
      where m.id = old.id;
    else
      update public.patient_messages m set direction_checked_at = now() where m.id = old.id;
    end if;
  end if;
  select array_agg(e ->> 'id') into fresh from jsonb_array_elements(_emails) e
  where not exists (select 1 from public.patient_messages x where x.ghl_message_id = e ->> 'id');
  added := private.store_ghl_messages(_contact, _emails);
  -- An email copied late may be older than the last time someone read the conversation. It counts as
  -- unread for them all the same, if it was received in the last 30 days.
  select min(m.sent_at) into since from public.patient_messages m
  where m.ghl_message_id = any (fresh) and m.direction = 'inbound' and m.sent_at > now() - interval '30 days';
  if since is not null then
    update public.patient_message_reads r set read_at = since - interval '1 millisecond'
    where r.read_at >= since and r.patient_id = (select p.id from public.patient_profiles p where p.ghl_contact_id = _contact);
    update public.contact_message_reads r set read_at = since - interval '1 millisecond'
    where r.read_at >= since and r.ghl_contact_id = _contact;
  end if;
  perform private.confirm_email_directions(
    (select jsonb_agg(jsonb_build_object('id', e ->> 'id', 'direction', e ->> 'direction')) from jsonb_array_elements(_emails) e where (e ->> 'known')::boolean));
  return added;
end;
$$;
comment on function private.store_ghl_email_thread(text, text, jsonb) is 'For the server: stores each email of a GoHighLevel thread by itself, turning a row kept under the thread''s id into the email it holds.';

create function public.claim_emails_to_check(_limit integer)
returns table (contact text, conversation text, message_ids text[]) language sql security invoker set search_path = ''
as $$ select * from private.claim_emails_to_check(_limit); $$;
create function public.confirm_email_directions(_messages jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select private.confirm_email_directions(_messages); $$;
create function public.store_ghl_email_thread(_contact text, _thread text, _emails jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select private.store_ghl_email_thread(_contact, _thread, _emails); $$;
revoke all on function
  private.claim_emails_to_check(integer), public.claim_emails_to_check(integer),
  private.confirm_email_directions(jsonb), public.confirm_email_directions(jsonb),
  private.store_ghl_email_thread(text, text, jsonb), public.store_ghl_email_thread(text, text, jsonb)
  from public, anon, authenticated;
grant execute on function
  private.claim_emails_to_check(integer), public.claim_emails_to_check(integer),
  private.confirm_email_directions(jsonb), public.confirm_email_directions(jsonb),
  private.store_ghl_email_thread(text, text, jsonb), public.store_ghl_email_thread(text, text, jsonb)
  to service_role;
