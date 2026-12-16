-- S-473, S-501: a TDL results file that cannot be filed must not take the time of the files behind
-- it, and must not be forgotten. Clinic Hub remembers which files have failed, so each run reads new
-- files first, and PAs are reminded of a stuck file once a day until it is filed. Only a SHA-256 of
-- the file's name is kept: no name and no content.

create table private.lab_feed_failures (
  name_hash text primary key check (name_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 1,
  first_failed_at timestamptz not null default now(),
  last_failed_at timestamptz not null default now(),
  announced_at timestamptz
);
revoke all on table private.lab_feed_failures from public, anon, authenticated, service_role;
comment on table private.lab_feed_failures is 'Lab result files not yet filed, by a hash of the file name. Read and written only by the server.';

-- Which of these files have failed before, and when each was last tried.
create function private.lab_feed_failures_among(_hashes text[])
returns table (name_hash text, last_failed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select f.name_hash, f.last_failed_at from private.lab_feed_failures f where f.name_hash = any (_hashes);
$$;

-- Notes a failure. True when PAs are due to hear about this file: never told, or not for 20 hours
-- (under a day, so a daily run at about the same hour never skips the reminder).
create function private.note_lab_feed_failure(_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  told timestamptz;
begin
  insert into private.lab_feed_failures (name_hash) values (_hash)
  on conflict (name_hash) do update
    set attempts = private.lab_feed_failures.attempts + 1, last_failed_at = now()
  returning announced_at into told;
  return told is null or told < now() - interval '20 hours';
end;
$$;

-- Called only once the alert has been saved, so an alert that failed is tried again.
create function private.mark_lab_feed_failures_announced(_hashes text[])
returns void
language sql
security definer
set search_path = ''
as $$
  update private.lab_feed_failures set announced_at = now() where name_hash = any (_hashes);
$$;

-- A file that has now been filed is forgotten, so a later file of the same name starts afresh.
create function private.clear_lab_feed_failure(_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.lab_feed_failures where name_hash = _hash;
$$;

create function public.lab_feed_failures_among(_hashes text[])
returns table (name_hash text, last_failed_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.lab_feed_failures_among(_hashes); $$;

create function public.note_lab_feed_failure(_hash text)
returns boolean language sql security invoker set search_path = ''
as $$ select private.note_lab_feed_failure(_hash); $$;

create function public.mark_lab_feed_failures_announced(_hashes text[])
returns void language sql security invoker set search_path = ''
as $$ select private.mark_lab_feed_failures_announced(_hashes); $$;

create function public.clear_lab_feed_failure(_hash text)
returns void language sql security invoker set search_path = ''
as $$ select private.clear_lab_feed_failure(_hash); $$;

revoke all on function
  private.lab_feed_failures_among(text[]), public.lab_feed_failures_among(text[]),
  private.note_lab_feed_failure(text), public.note_lab_feed_failure(text),
  private.mark_lab_feed_failures_announced(text[]), public.mark_lab_feed_failures_announced(text[]),
  private.clear_lab_feed_failure(text), public.clear_lab_feed_failure(text)
from public, anon, authenticated, service_role;
grant execute on function
  private.lab_feed_failures_among(text[]), public.lab_feed_failures_among(text[]),
  private.note_lab_feed_failure(text), public.note_lab_feed_failure(text),
  private.mark_lab_feed_failures_announced(text[]), public.mark_lab_feed_failures_announced(text[]),
  private.clear_lab_feed_failure(text), public.clear_lab_feed_failure(text)
to service_role;
