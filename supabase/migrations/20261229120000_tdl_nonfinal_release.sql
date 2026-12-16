-- S-474: a TDL report that is not final (preliminary, corrected or a test message), or whose order
-- the lab has written about again since, is released only after a doctor confirms they have checked.
-- A message that arrives after the confirmation asks for it again.

alter table public.lab_reports add column feed_checked_at timestamptz;
alter table public.lab_reports add column feed_checked_by uuid references public.staff_profiles (id) on delete restrict;
create index lab_reports_feed_checked_by_idx on public.lab_reports (feed_checked_by);
comment on column public.lab_reports.feed_checked_at is 'When a doctor confirmed that a report the lab feed marked as not final, or wrote about again, may be released.';

-- Why a feed report needs that confirmation, and since when. Internal: callers check who is asking.
create function private.feed_report_warnings_of(_report uuid)
returns table (warning text, since timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.hold_reason, m.received_at
  from public.lab_feed_messages m
  where m.lab_report_id = _report and m.hold_reason is not null
  union all
  select 'The lab has sent a later message for this order', max(o.received_at)
  from public.lab_feed_messages m
  join public.lab_feed_messages o
    on o.provider = m.provider and o.id <> m.id and o.received_at > m.received_at and o.status <> 'rejected'
   and upper(regexp_replace(o.order_number, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(m.order_number, '[^A-Za-z0-9]', '', 'g'))
  where m.lab_report_id = _report
  having count(*) > 0;
$$;
revoke all on function private.feed_report_warnings_of(uuid) from public, anon, authenticated, service_role;

-- For the report screen. A later message may still be waiting for a PA, which a doctor cannot read,
-- so only the fact of it is returned, to doctors, PAs and nurses who can open the record.
create function private.report_feed_warnings(_report uuid)
returns table (warning text, checked boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select w.warning, coalesce(r.feed_checked_at >= w.since, false)
  from public.lab_reports r
  cross join lateral private.feed_report_warnings_of(r.id) w
  where r.id = _report
    and ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('nurse')))
    and private.in_scope(r.patient_id);
$$;

create function private.confirm_feed_report(_report uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A doctor in scope, on a report not yet released; anyone else is refused here.
  perform private.report_for_doctor(_report);
  update public.lab_reports set feed_checked_at = now(), feed_checked_by = private.my_staff_id() where id = _report;
end;
$$;

-- Holds however the report is released.
create function private.feed_release_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from private.feed_report_warnings_of(new.id) w
    where new.feed_checked_at is null or new.feed_checked_at < w.since
  ) then
    raise exception 'The lab marked these results as not final, or has written about this order again. Confirm on the report that you have checked, then release.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.feed_release_gate() from public, anon, authenticated, service_role;
create trigger lab_reports_feed_release_gate before update of released_at on public.lab_reports
  for each row when (old.released_at is null and new.released_at is not null)
  execute function private.feed_release_gate();

create function public.report_feed_warnings(_report uuid)
returns table (warning text, checked boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.report_feed_warnings(_report); $$;

create function public.confirm_feed_report(_report uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.confirm_feed_report(_report); $$;

revoke all on function
  private.report_feed_warnings(uuid), public.report_feed_warnings(uuid),
  private.confirm_feed_report(uuid), public.confirm_feed_report(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  private.report_feed_warnings(uuid), public.report_feed_warnings(uuid),
  private.confirm_feed_report(uuid), public.confirm_feed_report(uuid)
to authenticated;
