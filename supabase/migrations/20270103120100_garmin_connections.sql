-- Garmin links. Garmin sends a patient's daily summaries to Clinic Hub when their watch syncs (push),
-- each marked with Garmin's own id for the person, never their name. Clinic Hub keeps that id on the
-- link so it can tell whose figures arrived, and removes the link when Garmin says the person withdrew.
--
--   1. Readings can come from Garmin.
--   2. The link keeps Garmin's id for the person, unique among Garmin links.
--   3. Functions for server code only: record that id, find the patient for it, remove a link Garmin
--      says was withdrawn, undo a link that could not be finished. Synced readings now label Garmin as the device.

-- 1. Where a reading came from ---------------------------------------------------------------------

alter table public.wearable_readings drop constraint wearable_readings_source_check;
alter table public.wearable_readings
  add constraint wearable_readings_source_check check (source in ('manual', 'oura', 'whoop', 'garmin'));

-- 2. The provider's id for the person ------------------------------------------------------------

alter table public.wearable_connections
  add column external_user_id text check (external_user_id is null or char_length(external_user_id) between 1 and 200);
comment on column public.wearable_connections.external_user_id is 'The provider''s own id for the person (Garmin''s API user id), used to match the figures Garmin sends. Not granted to signed-in users.';
create unique index wearable_connections_external_user_idx on public.wearable_connections (provider, external_user_id)
  where external_user_id is not null;
comment on table public.wearable_connections is 'A patient''s linked Oura, WHOOP or Garmin account. The tokens are encrypted by the server and read by server code only.';

-- 3. Functions -------------------------------------------------------------------------------------

-- Records the provider's id for the person on a link, straight after it is made. The same Garmin
-- account cannot be linked to two records: the second is refused, and the caller removes that link.
create function private.set_wearable_external_user(_connection uuid, _external text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  conn public.wearable_connections;
begin
  if _external is null or char_length(_external) not between 1 and 200 then
    raise exception 'The provider''s id for the person is missing.' using errcode = '22023';
  end if;
  select * into conn from public.wearable_connections where id = _connection;
  if not found then
    raise exception 'No such link.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.wearable_connections c
    where c.provider = conn.provider and c.external_user_id = _external and c.id <> _connection
  ) then
    raise exception 'That account is already linked to another record.' using errcode = '23505';
  end if;
  perform set_config('app.system_actor', 'wearable-sync', true);
  update public.wearable_connections set external_user_id = _external where id = _connection;
  perform set_config('app.system_actor', '', true);
end;
$$;

-- The link, and its patient, for figures the provider sent. Only a link whose patient still agrees to
-- wearables and whose record is not archived; otherwise nothing, and the figures are dropped.
create function private.wearable_link_for_external(_provider public.wearable_provider, _external text)
returns table (connection_id uuid, patient_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.patient_id
  from public.wearable_connections c
  join public.patient_profiles pp on pp.id = c.patient_id and pp.archived_at is null
  where c.provider = _provider
    and c.external_user_id = _external
    and private.has_wearable_consent(c.patient_id);
$$;

-- The provider says the person withdrew access on its side: the link and its tokens go. Readings stay.
create function private.drop_wearable_for_external(_provider public.wearable_provider, _external text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  gone int;
begin
  perform set_config('app.system_actor', 'wearable-sync', true);
  delete from public.wearable_connections where provider = _provider and external_user_id = _external;
  get diagnostics gone = row_count;
  perform set_config('app.system_actor', '', true);
  return gone;
end;
$$;

-- Undoes a link that could not be finished (the provider's id for the person was missing or already
-- linked to another record). Server code only, straight after the link was saved.
create function private.remove_wearable_connection(_connection uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'wearable-sync', true);
  delete from public.wearable_connections where id = _connection;
  perform set_config('app.system_actor', '', true);
end;
$$;

-- Synced readings name the device they came from.
create or replace function private.upsert_wearable_readings(_patient uuid, _provider public.wearable_provider, _rows jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  stored int := 0;
  metric_value public.wearable_metric;
  val numeric;
  day date;
begin
  if jsonb_typeof(_rows) is distinct from 'array' or jsonb_array_length(_rows) > 600 then
    raise exception 'Send up to 600 readings as a list.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.wearable_connections c where c.patient_id = _patient and c.provider = _provider) then
    raise exception 'No wearable is linked for that patient.' using errcode = '22023';
  end if;
  perform set_config('app.system_actor', 'wearable-sync', true);
  for item in select * from jsonb_array_elements(_rows) loop
    begin
      metric_value := (item ->> 'metric')::public.wearable_metric;
      val := (item ->> 'value')::numeric;
      day := (item ->> 'measured_on')::date;
    exception when others then
      continue;
    end;
    if val is null or val <= -1000000 or val >= 1000000 or day is null or day < date '2000-01-01' or day > current_date + 1 then
      continue;
    end if;
    -- The table's own range check for each metric can refuse a figure: skip that one, keep the rest.
    begin
      insert into public.wearable_readings (patient_id, metric, value, measured_on, device, entered_by, source)
      values (
        _patient, metric_value, val, day,
        case _provider::text when 'oura' then 'Oura' when 'whoop' then 'WHOOP' when 'garmin' then 'Garmin' else initcap(_provider::text) end,
        null, _provider::text
      )
      on conflict (patient_id, metric, measured_on, source) where source <> 'manual' and archived_at is null
      do update set value = excluded.value;
      stored := stored + 1;
    exception when others then
      continue;
    end;
  end loop;
  perform set_config('app.system_actor', '', true);
  return stored;
end;
$$;

-- Wrappers and grants: server code only -----------------------------------------------------------

create function public.set_wearable_external_user(_connection uuid, _external text)
returns void language sql security invoker set search_path = ''
as $$ select private.set_wearable_external_user(_connection, _external); $$;
create function public.wearable_link_for_external(_provider public.wearable_provider, _external text)
returns table (connection_id uuid, patient_id uuid) language sql stable security invoker set search_path = ''
as $$ select * from private.wearable_link_for_external(_provider, _external); $$;
create function public.drop_wearable_for_external(_provider public.wearable_provider, _external text)
returns int language sql security invoker set search_path = ''
as $$ select private.drop_wearable_for_external(_provider, _external); $$;
create function public.remove_wearable_connection(_connection uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.remove_wearable_connection(_connection); $$;

revoke all on function
  private.set_wearable_external_user(uuid, text),
  private.wearable_link_for_external(public.wearable_provider, text),
  private.drop_wearable_for_external(public.wearable_provider, text),
  private.remove_wearable_connection(uuid),
  public.remove_wearable_connection(uuid),
  public.set_wearable_external_user(uuid, text),
  public.wearable_link_for_external(public.wearable_provider, text),
  public.drop_wearable_for_external(public.wearable_provider, text)
from public, anon, authenticated;

grant execute on function
  private.set_wearable_external_user(uuid, text),
  private.wearable_link_for_external(public.wearable_provider, text),
  private.drop_wearable_for_external(public.wearable_provider, text),
  private.remove_wearable_connection(uuid),
  public.remove_wearable_connection(uuid),
  public.set_wearable_external_user(uuid, text),
  public.wearable_link_for_external(public.wearable_provider, text),
  public.drop_wearable_for_external(public.wearable_provider, text)
to service_role;
