-- Fix: lab reports have no archived_at column (a report is never archived), so the nightly research
-- snapshot from 20261216120000 failed every night. The same function without that condition.

create or replace function private.take_research_snapshot()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved integer;
begin
  with consenting as (
    select p.id from public.patient_profiles p where p.archived_at is null and private.has_research_consent(p.id)
  ),
  starts as (
    select md.patient_id, lower(btrim(md.name)) as medicine, min(md.start_date) as started
    from public.medications md join consenting c on c.id = md.patient_id
    where md.archived_at is null
    group by md.patient_id, lower(btrim(md.name))
  ),
  readings as (
    select r.patient_id, r.marker_id, r.value_numeric as value, coalesce(r.unit, m.unit) as unit,
      coalesce(l.sample_date, l.received_at::date) as on_day
    from public.results r
    join consenting c on c.id = r.patient_id
    join public.markers m on m.id = r.marker_id
    join public.lab_reports l on l.id = r.lab_report_id
    where r.value_numeric is not null and l.status in ('reviewed', 'released')
  ),
  base as (
    select distinct on (s.patient_id, s.medicine, rd.marker_id) s.patient_id, s.medicine, rd.marker_id, s.started, rd.value, rd.unit
    from starts s join readings rd on rd.patient_id = s.patient_id
    where rd.on_day between s.started - 180 and s.started
    order by s.patient_id, s.medicine, rd.marker_id, rd.on_day desc
  ),
  points as (
    select 'Before'::text as timepoint, b.medicine, b.marker_id, b.value, null::numeric as change, b.unit from base b
    union all
    select x.timepoint, x.medicine, x.marker_id, x.value, x.value - x.base_value, x.unit from (
      select distinct on (b.patient_id, b.medicine, b.marker_id, t.label) t.label as timepoint, b.medicine, b.marker_id, rd.value, b.value as base_value, rd.unit
      from base b
      cross join (values ('About 3 months', 45, 135, 90), ('About 6 months', 136, 270, 180)) as t(label, lo, hi, target)
      join readings rd on rd.patient_id = b.patient_id and rd.marker_id = b.marker_id and rd.on_day between b.started + t.lo and b.started + t.hi
      order by b.patient_id, b.medicine, b.marker_id, t.label, abs((rd.on_day - b.started) - t.target)
    ) x
  )
  insert into public.research_snapshots (taken_on, medicine, marker_id, timepoint, patients, average_value, average_change, unit)
  select (now() at time zone 'Europe/London')::date, p.medicine, p.marker_id, p.timepoint, count(*)::integer,
    round(avg(p.value), 2), round(avg(p.change), 2), max(p.unit)
  from points p
  group by p.medicine, p.marker_id, p.timepoint
  having count(*) >= 5
  on conflict (taken_on, medicine, marker_id, timepoint) do update
    set patients = excluded.patients, average_value = excluded.average_value, average_change = excluded.average_change, unit = excluded.unit;
  get diagnostics saved = row_count;
  return saved;
end;
$$;
