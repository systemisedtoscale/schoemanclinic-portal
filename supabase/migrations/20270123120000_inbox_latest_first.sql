-- The patient inbox stopped loading on the clinic's real history: both lists tidied the full text of every
-- message ever imported to make a one-line preview, then kept one a person, and ran past the time limit.
-- Now the latest message is found first, without its text, and only the 300 shown are read in full. Who
-- sees what, the order, the names and the unread counts are unchanged.

create or replace function private.patient_conversations(_junk boolean)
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
  with latest as materialized (
    select distinct on (m.patient_id) m.patient_id, m.ghl_contact_id, m.id, m.sent_at
    from public.patient_messages m
    where m.patient_id is not null
      and (m.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
    order by m.patient_id, m.sent_at desc
  ),
  shown as materialized (
    select l.patient_id, l.id, l.sent_at, s.handled_by
    from latest l
    left join public.conversation_states s on s.ghl_contact_id = l.ghl_contact_id
    where private.in_scope(l.patient_id) and (s.junked_at is not null) = _junk
    order by l.sent_at desc
    limit 300
  )
  select w.patient_id, m.ghl_contact_id, p.first_name || ' ' || p.last_name, p.clinic_ref, m.sent_at, m.channel, m.direction,
    coalesce(nullif(left(regexp_replace(left(m.body, 1000), '\s+', ' ', 'g'), 140), ''), m.subject, case when m.channel = 'call' then 'Phone call' end, ''),
    (select count(*)::integer from public.patient_messages x
      where x.patient_id = w.patient_id and x.direction = 'inbound' and x.channel <> 'call'
        and (x.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
        and x.sent_at > now() - interval '30 days'
        and x.sent_at > coalesce((select r.read_at from public.patient_message_reads r
                                  where r.patient_id = w.patient_id and r.user_id = (select auth.uid())), '-infinity'::timestamptz)),
    h.full_name
  from shown w
  join public.patient_messages m on m.id = w.id
  join public.patient_profiles p on p.id = w.patient_id
  left join public.profiles h on h.id = w.handled_by
  order by w.sent_at desc;
$$;

create or replace function private.contact_conversations(_junk boolean)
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
  with latest as materialized (
    select distinct on (m.ghl_contact_id) m.ghl_contact_id, m.id, m.sent_at
    from public.patient_messages m
    where m.patient_id is null
      and ((select private.has_role('pa')) or (select private.has_role('admin')))
      and (m.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
    order by m.ghl_contact_id, m.sent_at desc
  ),
  shown as materialized (
    select l.ghl_contact_id, l.id, l.sent_at, s.handled_by
    from latest l
    left join public.conversation_states s on s.ghl_contact_id = l.ghl_contact_id
    where (s.junked_at is not null) = _junk
    order by l.sent_at desc
    limit 300
  )
  select w.ghl_contact_id,
    coalesce((select x.sender_label from public.patient_messages x
      where x.ghl_contact_id = w.ghl_contact_id and x.patient_id is null and x.sender_label is not null
        and (x.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
      order by x.sent_at desc limit 1), 'Unknown contact'),
    m.sent_at, m.channel, m.direction,
    coalesce(nullif(left(regexp_replace(left(m.body, 1000), '\s+', ' ', 'g'), 140), ''), m.subject, case when m.channel = 'call' then 'Phone call' end, ''),
    (select count(*)::integer from public.patient_messages x
      where x.ghl_contact_id = w.ghl_contact_id and x.patient_id is null and x.direction = 'inbound' and x.channel <> 'call'
        and (x.channel not in ('facebook', 'instagram') or (select private.reads_social_messages()))
        and x.sent_at > now() - interval '30 days'
        and x.sent_at > coalesce((select r.read_at from public.contact_message_reads r
                                  where r.ghl_contact_id = w.ghl_contact_id and r.user_id = (select auth.uid())), '-infinity'::timestamptz)),
    h.full_name
  from shown w
  join public.patient_messages m on m.id = w.id
  left join public.profiles h on h.id = w.handled_by
  order by w.sent_at desc;
$$;
