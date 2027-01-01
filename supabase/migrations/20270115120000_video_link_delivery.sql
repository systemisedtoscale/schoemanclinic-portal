-- Joining links that are made after the booking (lib/booking/video-links.ts) are saved only for the
-- booking they were made for, and each is sent once (security review, January 2027).
--
--   1. video_link_sent_at: when the patient was sent the link, or the team told it did not arrive.
--   2. A move or a cancellation clears the link in the same step, so an old one cannot outlive it.
--   3. Functions for the server only: list what is waiting, save a link if the booking is unchanged,
--      take a link to send, mark it sent, and let go of a calendar event that is gone.

alter table public.appointments add column video_link_sent_at timestamptz;
comment on column public.appointments.video_link_sent_at is 'When the patient was sent the joining link, or the team told that it did not reach them. Empty while it still has to go.';

-- Links made before this were sent with the booking: nobody is messaged again.
select set_config('app.system_actor', 'video-links-backfill', true);
update public.appointments set video_link_sent_at = now() where video_link is not null;
select set_config('app.system_actor', '', true);

-- Kept for a server still running the version before this one, which sends the link as it saves it.
create or replace function private.set_appointment_video_link(_appointment uuid, _link text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if _link is not null and _link !~ '^https://meet\.google\.com/[a-z0-9-]{3,40}$' then
    raise exception 'That is not a Google Meet link.' using errcode = '22023';
  end if;
  perform set_config('app.system_actor', 'calendar-sync', true);
  update public.appointments
  set video_link = _link, video_link_sent_at = case when _link is null then null else now() end
  where id = _appointment and source = 'clinic_hub';
end;
$$;

-- synced_at is when the calendar side was last touched. Setting it here keeps the daily run away from a
-- booking that is being moved at this moment.
create function private.clear_video_link_on_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.video_link := null;
  new.video_link_sent_at := null;
  new.synced_at := now();
  return new;
end;
$$;
comment on function private.clear_video_link_on_change() is 'Trigger: a booking that moves or is cancelled loses its joining link at once.';
create trigger appointments_clear_video_link before update of starts_at, clinician_id, status on public.appointments
  for each row
  when (
    new.source = 'clinic_hub' and (
      new.starts_at is distinct from old.starts_at
      or new.clinician_id is distinct from old.clinician_id
      or (new.status = 'cancelled' and old.status <> 'cancelled')
    )
  )
  execute function private.clear_video_link_on_change();

-- Coming video appointments with no link, or with one that was never sent. Bookings made or touched in the
-- last ten minutes are left to the request that is handling them. total counts all of them, past the limit.
create function private.video_links_waiting(_clinician_user uuid, _limit integer)
returns table (appointment_id uuid, clinician_user uuid, connected boolean, has_link boolean, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, s.user_id, g.user_id is not null, a.video_link is not null, count(*) over ()
  from public.appointments a
  join public.patient_profiles p on p.id = a.patient_id and p.archived_at is null
  join public.staff_profiles s on s.id = a.clinician_id
  left join public.locations l on l.id = a.location_id
  left join public.appointment_types t on t.id = a.appointment_type_id
  left join public.google_calendar_connections g on g.user_id = s.user_id
  where a.source = 'clinic_hub' and a.status in ('booked', 'confirmed') and a.starts_at > now()
    and case when a.format is not null then a.format = 'video' else coalesce(l.kind = 'video', false) or coalesce(t.location_kind = 'video', false) end
    and a.video_link_sent_at is null
    and a.created_at < now() - interval '10 minutes'
    and (a.synced_at is null or a.synced_at < now() - interval '10 minutes')
    and (_clinician_user is null or s.user_id = _clinician_user)
  order by (a.video_link is not null or g.user_id is not null) desc, a.starts_at, a.id
  limit _limit;
$$;
comment on function private.video_links_waiting(uuid, integer) is 'Coming video appointments whose joining link still has to be made or sent. Server only.';

-- Saves the calendar event, and the link if there is one, only while the booking is as it was read. True
-- when saved: only then is the link sent.
create function private.save_video_link(_appointment uuid, _clinician uuid, _starts_at timestamptz, _event text, _link text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(btrim(_event), '') = '' then
    raise exception 'Name the calendar event.' using errcode = '22023';
  end if;
  if _link is not null and _link !~ '^https://meet\.google\.com/[a-z0-9-]{3,40}$' then
    raise exception 'That is not a Google Meet link.' using errcode = '22023';
  end if;
  perform set_config('app.system_actor', 'calendar-sync', true);
  update public.appointments
  set external_id = _event, video_link = _link, video_link_sent_at = null, synced_at = now()
  where id = _appointment and source = 'clinic_hub' and status in ('booked', 'confirmed')
    and clinician_id = _clinician and starts_at = _starts_at and video_link is null;
  return found;
end;
$$;
comment on function private.save_video_link(uuid, uuid, timestamptz, text, text) is 'Saves a calendar event and joining link if the booking has not been moved, cancelled or given a link since. Server only.';

-- Takes a saved link that was never sent, so that two runs at once do not both send it.
create function private.claim_video_link(_appointment uuid, _clinician uuid, _starts_at timestamptz, _link text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'calendar-sync', true);
  update public.appointments set synced_at = now()
  where id = _appointment and source = 'clinic_hub' and status in ('booked', 'confirmed')
    and clinician_id = _clinician and starts_at = _starts_at and video_link = _link
    and video_link_sent_at is null and (synced_at is null or synced_at < now() - interval '10 minutes');
  return found;
end;
$$;
comment on function private.claim_video_link(uuid, uuid, timestamptz, text) is 'Takes an unsent joining link for sending, once in ten minutes. Server only.';

create function private.mark_video_link_sent(_appointment uuid, _link text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'calendar-sync', true);
  update public.appointments set video_link_sent_at = now()
  where id = _appointment and source = 'clinic_hub' and video_link = _link and video_link_sent_at is null;
end;
$$;
comment on function private.mark_video_link_sent(uuid, text) is 'Records that this joining link was dealt with. A link replaced since is not marked. Server only.';

create function private.clear_calendar_event(_appointment uuid, _event text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'calendar-sync', true);
  update public.appointments set external_id = null
  where id = _appointment and source = 'clinic_hub' and external_id = _event;
end;
$$;
comment on function private.clear_calendar_event(uuid, text) is 'Lets go of a calendar event that is gone, unless the booking already has another. Server only.';

create function public.video_links_waiting(_clinician_user uuid, _limit integer)
returns table (appointment_id uuid, clinician_user uuid, connected boolean, has_link boolean, total bigint)
language sql stable security invoker set search_path = ''
as $$ select * from private.video_links_waiting(_clinician_user, _limit); $$;
create function public.save_video_link(_appointment uuid, _clinician uuid, _starts_at timestamptz, _event text, _link text)
returns boolean language sql security invoker set search_path = ''
as $$ select private.save_video_link(_appointment, _clinician, _starts_at, _event, _link); $$;
create function public.claim_video_link(_appointment uuid, _clinician uuid, _starts_at timestamptz, _link text)
returns boolean language sql security invoker set search_path = ''
as $$ select private.claim_video_link(_appointment, _clinician, _starts_at, _link); $$;
create function public.mark_video_link_sent(_appointment uuid, _link text)
returns void language sql security invoker set search_path = ''
as $$ select private.mark_video_link_sent(_appointment, _link); $$;
create function public.clear_calendar_event(_appointment uuid, _event text)
returns void language sql security invoker set search_path = ''
as $$ select private.clear_calendar_event(_appointment, _event); $$;

revoke all on function
  private.clear_video_link_on_change(),
  private.video_links_waiting(uuid, integer), public.video_links_waiting(uuid, integer),
  private.save_video_link(uuid, uuid, timestamptz, text, text), public.save_video_link(uuid, uuid, timestamptz, text, text),
  private.claim_video_link(uuid, uuid, timestamptz, text), public.claim_video_link(uuid, uuid, timestamptz, text),
  private.mark_video_link_sent(uuid, text), public.mark_video_link_sent(uuid, text),
  private.clear_calendar_event(uuid, text), public.clear_calendar_event(uuid, text)
from public, anon, authenticated;
grant execute on function
  private.video_links_waiting(uuid, integer), public.video_links_waiting(uuid, integer),
  private.save_video_link(uuid, uuid, timestamptz, text, text), public.save_video_link(uuid, uuid, timestamptz, text, text),
  private.claim_video_link(uuid, uuid, timestamptz, text), public.claim_video_link(uuid, uuid, timestamptz, text),
  private.mark_video_link_sent(uuid, text), public.mark_video_link_sent(uuid, text),
  private.clear_calendar_event(uuid, text), public.clear_calendar_event(uuid, text)
to service_role;
