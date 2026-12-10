-- A video appointment gets a Google Meet link when it is booked, made in the clinician's Google
-- Calendar with the event (Dr Schoeman's request, 10 December 2026). The link is kept on the
-- appointment so the patient sees it in their portal and the clinician on the booking.

alter table public.appointments add column video_link text
  check (video_link is null or video_link ~ '^https://meet\.google\.com/[a-z0-9-]{3,40}$');
comment on column public.appointments.video_link is 'The Google Meet link for a video appointment, made with its calendar event. Empty otherwise.';

-- The server stores the event and its Meet link together, as the named job 'calendar-sync'.
create function private.set_appointment_video_link(_appointment uuid, _link text)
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
  update public.appointments set video_link = _link where id = _appointment and source = 'clinic_hub';
end;
$$;
create function public.set_appointment_video_link(_appointment uuid, _link text)
returns void language sql security invoker set search_path = ''
as $$ select private.set_appointment_video_link(_appointment, _link); $$;

revoke all on function private.set_appointment_video_link(uuid, text), public.set_appointment_video_link(uuid, text) from public, anon, authenticated;
grant execute on function private.set_appointment_video_link(uuid, text), public.set_appointment_video_link(uuid, text) to service_role;
