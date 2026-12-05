-- Clinic Hub keeps looking, every day (Dr Schoeman, 5 December 2026): flags on patient records that
-- the nightly job finds and keeps up to date, reviews Claude writes overnight for patients with
-- something new, a weekly digest of what the team is writing in its notes, and research figures
-- recorded each day so they build up over time.
--
-- Claude does not learn from the data: nothing here trains a model. What improves is what Clinic
-- Hub gives Claude to work with: new results and notes, the library, and the doctors' verdicts.
--
--   1. Record flags, from the trend rules (and one per overnight review). Doctors, nurses and longevity
--      coaches who can open the record read them; doctors, nurses and longevity coaches mark each one seen, acting on it or not relevant.
--      Only the nightly job writes them.
--   2. Overnight reviews: record_reviews gains a source, and a review written overnight has no doctor.
--   3. The weekly digest of signed notes, for doctors: themes only, no patient named.
--   4. Research snapshots: each day's research figures for consenting patients, five or more only.
--   5. What the doctors' verdicts say, by kind of point, so Claude can be told.
--   6. The nightly job's own bookkeeping: where it got to, and the batches waiting at Anthropic.

-- 1. Record flags ---------------------------------------------------------------------------------------

create table public.record_flags (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  marker_id uuid references public.markers (id) on delete restrict,
  rule text not null check (rule in ('out_now', 'drifting', 'repeated', 'near_edge', 'review')),
  review_id uuid references public.record_reviews (id) on delete restrict,
  text text not null check (char_length(text) between 1 and 300),
  status text not null default 'new' check (status in ('new', 'seen', 'acting', 'not_relevant')),
  status_by uuid references public.staff_profiles (id) on delete restrict,
  status_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- When the rule stopped finding it (the next result came back in range, say). Kept, never deleted.
  cleared_at timestamptz,
  check ((rule = 'review') = (review_id is not null)),
  check ((rule = 'review') or marker_id is not null)
);
comment on table public.record_flags is 'Things Clinic Hub spotted on a patient''s record overnight: a marker the trend rules flag, or an overnight review with points worth a look. Written only by the nightly job; the team marks each one.';
create unique index record_flags_rule_key on public.record_flags (patient_id, marker_id, rule) where rule <> 'review';
create index record_flags_patient_idx on public.record_flags (patient_id, status) where cleared_at is null;
create index record_flags_marker_idx on public.record_flags (marker_id);
create index record_flags_review_idx on public.record_flags (review_id);
create index record_flags_status_by_idx on public.record_flags (status_by);
create trigger record_flags_write_audit_log after insert or update or delete on public.record_flags
  for each row execute function private.write_audit_log();

alter table public.record_flags enable row level security;
alter table public.record_flags force row level security;
revoke all on table public.record_flags from public, anon, authenticated, service_role;
grant select on public.record_flags to authenticated;

create policy "Clinicians read the flags on records they can open" on public.record_flags
  for select to authenticated
  using (
    private.is_clinician()
    and private.in_scope(patient_id)
    -- A flag for an overnight review is for doctors, like the review.
    and (rule <> 'review' or (select private.has_role('doctor')))
  );

-- The nightly job saves one patient's rule flags: new ones added, those still found kept (and shown
-- as new again if they had cleared), and those no longer found cleared.
create function private.save_rule_flags(_patient uuid, _flags jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f jsonb;
begin
  if jsonb_typeof(_flags) <> 'array' then
    raise exception 'Flags are a list.' using errcode = '22023';
  end if;
  perform set_config('app.system_actor', 'nightly-flags', true);
  for f in select * from jsonb_array_elements(_flags) loop
    insert into public.record_flags (patient_id, marker_id, rule, text)
    values (_patient, (f ->> 'marker_id')::uuid, f ->> 'rule', left(f ->> 'text', 300))
    on conflict (patient_id, marker_id, rule) where rule <> 'review' do update
      set text = excluded.text,
          last_seen_at = now(),
          status = case when public.record_flags.cleared_at is not null then 'new' else public.record_flags.status end,
          status_by = case when public.record_flags.cleared_at is not null then null else public.record_flags.status_by end,
          status_at = case when public.record_flags.cleared_at is not null then null else public.record_flags.status_at end,
          first_seen_at = case when public.record_flags.cleared_at is not null then now() else public.record_flags.first_seen_at end,
          cleared_at = null
      where public.record_flags.text is distinct from excluded.text or public.record_flags.cleared_at is not null
        or public.record_flags.last_seen_at < now() - interval '1 day';
  end loop;
  update public.record_flags rf set cleared_at = now()
  where rf.patient_id = _patient and rf.rule <> 'review' and rf.cleared_at is null
    and not exists (
      select 1 from jsonb_array_elements(_flags) x
      where (x ->> 'marker_id')::uuid = rf.marker_id and x ->> 'rule' = rf.rule
    );
end;
$$;

-- The team marks a flag. Clinicians only, on records they can open.
create function private.set_record_flag_status(_flag uuid, _status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  staff uuid := private.my_staff_id();
  patient uuid;
begin
  select rf.patient_id into patient from public.record_flags rf where rf.id = _flag;
  if staff is null or patient is null or not private.is_clinician() or not private.in_scope(patient) then
    raise exception 'You cannot mark this flag.' using errcode = '42501';
  end if;
  if _status not in ('new', 'seen', 'acting', 'not_relevant') then
    raise exception 'That is not a status Clinic Hub knows.' using errcode = '22023';
  end if;
  if exists (select 1 from public.record_flags rf where rf.id = _flag and rf.rule = 'review') and not (select private.has_role('doctor')) then
    raise exception 'Only doctors mark a review.' using errcode = '42501';
  end if;
  update public.record_flags set status = _status, status_by = staff, status_at = now() where id = _flag;
end;
$$;
create function public.set_record_flag_status(_flag uuid, _status text)
returns void language sql security invoker set search_path = ''
as $$ select private.set_record_flag_status(_flag, _status); $$;

-- 2. Overnight reviews -----------------------------------------------------------------------------------

alter table public.record_reviews alter column requested_by drop not null;
alter table public.record_reviews add column source text not null default 'doctor' check (source in ('doctor', 'overnight'));
alter table public.record_reviews add constraint record_reviews_source_requester_check check ((source = 'doctor') = (requested_by is not null));
comment on column public.record_reviews.source is 'doctor: a doctor asked for it. overnight: the nightly job asked, because something new arrived.';

create function private.save_overnight_review(_patient uuid, _model text, _items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved uuid;
  points integer;
begin
  perform set_config('app.system_actor', 'nightly-review', true);
  insert into public.record_reviews (patient_id, requested_by, source, model, items)
  values (_patient, null, 'overnight', _model, _items)
  returning id into saved;
  points := jsonb_array_length(_items);
  if points > 0 then
    insert into public.record_flags (patient_id, rule, review_id, text)
    values (_patient, 'review', saved,
      'Overnight review: ' || points || case when points = 1 then ' point' else ' points' end || ' worth a closer look');
  end if;
  return saved;
end;
$$;

-- 3. The weekly digest of notes ----------------------------------------------------------------------------

create table public.note_digests (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  notes_read integer not null check (notes_read >= 0),
  -- [{ "theme": text, "detail": text, "how_often": text }]
  items jsonb not null check (case when jsonb_typeof(items) = 'array' then jsonb_array_length(items) <= 20 and octet_length(items::text) <= 50000 else false end),
  model text not null check (char_length(model) between 1 and 60),
  created_at timestamptz not null default now()
);
comment on table public.note_digests is 'Once a week, Claude''s summary of what the team''s signed notes are about: recurring symptoms, treatments started, questions coming up. Themes only: no patient is named.';
create trigger note_digests_write_audit_log after insert or update or delete on public.note_digests
  for each row execute function private.write_audit_log();

alter table public.note_digests enable row level security;
alter table public.note_digests force row level security;
revoke all on table public.note_digests from public, anon, authenticated, service_role;
grant select on public.note_digests to authenticated;
create policy "Doctors read the weekly digest" on public.note_digests
  for select to authenticated
  using ((select private.has_role('doctor')) and private.my_staff_id() is not null);

create function private.save_note_digest(_week date, _notes integer, _model text, _items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'weekly-digest', true);
  insert into public.note_digests (week_start, notes_read, model, items) values (_week, _notes, _model, _items)
  on conflict (week_start) do nothing;
end;
$$;

-- 4. Research snapshots --------------------------------------------------------------------------------------

create table public.research_snapshots (
  id uuid primary key default gen_random_uuid(),
  taken_on date not null,
  medicine text not null check (char_length(medicine) between 1 and 200),
  marker_id uuid not null references public.markers (id) on delete restrict,
  timepoint text not null check (timepoint in ('Before', 'About 3 months', 'About 6 months')),
  patients integer not null check (patients >= 5),
  average_value numeric not null,
  average_change numeric,
  unit text,
  unique (taken_on, medicine, marker_id, timepoint)
);
comment on table public.research_snapshots is 'Each day''s research figures for patients who agreed to anonymised research: how a marker moved after a medicine or supplement started. Averages for five or more patients only; no patient in it.';
create index research_snapshots_marker_idx on public.research_snapshots (marker_id);
create index research_snapshots_pair_idx on public.research_snapshots (medicine, marker_id, taken_on desc);

alter table public.research_snapshots enable row level security;
alter table public.research_snapshots force row level security;
revoke all on table public.research_snapshots from public, anon, authenticated, service_role;
grant select on public.research_snapshots to authenticated;
create policy "Doctors and admins read research figures" on public.research_snapshots
  for select to authenticated
  using (((select private.has_role('doctor')) or (select private.has_role('admin'))) and private.my_staff_id() is not null);

-- The same method as research_outcomes, for every medicine and marker at once: the start is each
-- consenting patient's first record of the medicine (by its name, in lower case), the baseline their
-- latest signed-off result in the six months before, and the follow-ups the results nearest three and
-- six months after. Only pairs with five or more patients at a time point are kept.
create function private.take_research_snapshot()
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
    where r.value_numeric is not null and l.status in ('reviewed', 'released') and l.archived_at is null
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

-- When each pair was first recorded, and with how many patients, for "followed since".
create function private.research_first_seen()
returns table (medicine text, marker_id uuid, first_on date, patients integer)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (s.medicine, s.marker_id) s.medicine, s.marker_id, s.taken_on, s.patients
  from public.research_snapshots s
  where s.timepoint = 'Before' and ((select private.has_role('doctor')) or (select private.has_role('admin'))) and private.my_staff_id() is not null
  order by s.medicine, s.marker_id, s.taken_on;
$$;
create function public.research_first_seen()
returns table (medicine text, marker_id uuid, first_on date, patients integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.research_first_seen(); $$;

-- 5. What the doctors' verdicts say ---------------------------------------------------------------------------

-- Counts by kind of point across the clinic, never which patient or which doctor.
create function private.review_feedback_summary()
returns table (kind text, useful integer, not_relevant integer)
language sql
stable
security definer
set search_path = ''
as $$
  select i ->> 'kind', count(*) filter (where f.verdict = 'useful')::integer, count(*) filter (where f.verdict = 'not_relevant')::integer
  from public.record_review_feedback f
  join public.record_reviews r on r.id = f.review_id
  cross join lateral (select r.items -> f.item_no as i) x
  where i is not null
  group by i ->> 'kind';
$$;
create function public.review_feedback_summary()
returns table (kind text, useful integer, not_relevant integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.review_feedback_summary() where current_user = 'service_role' or (select private.has_role('doctor')) or (select private.has_role('admin')); $$;

-- 6. The nightly job's bookkeeping -------------------------------------------------------------------------------

create table private.intelligence_progress (
  job text primary key check (job in ('flags', 'reviews')),
  -- Everything that arrived before this has been looked at.
  done_until timestamptz not null default '-infinity',
  updated_at timestamptz not null default now()
);
revoke all on table private.intelligence_progress from public, anon, authenticated, service_role;
insert into private.intelligence_progress (job) values ('flags'), ('reviews') on conflict do nothing;

create table private.ai_batches (
  id uuid primary key default gen_random_uuid(),
  batch_id text not null unique check (char_length(batch_id) between 1 and 200),
  kind text not null check (kind in ('review', 'digest')),
  -- For a digest, the week and the number of notes read.
  week_start date,
  notes_read integer,
  -- For reviews: each patient's source ids and their links, so the answers can be linked tomorrow.
  context jsonb not null default '{}' check (jsonb_typeof(context) = 'object'),
  model text not null,
  created_at timestamptz not null default now(),
  collected_at timestamptz
);
revoke all on table private.ai_batches from public, anon, authenticated, service_role;

create function private.intelligence_since(_job text)
returns timestamptz language sql stable security definer set search_path = ''
as $$ select p.done_until from private.intelligence_progress p where p.job = _job; $$;

create function private.intelligence_done(_job text, _until timestamptz)
returns void language sql security definer set search_path = ''
as $$ update private.intelligence_progress set done_until = greatest(done_until, _until), updated_at = now() where job = _job; $$;

-- Patients with a result or a signed note that arrived in the window, with when the latest arrived,
-- in that order: a run that stops part way can move the window on to the last patient it finished.
create function private.patients_with_news(_since timestamptz, _until timestamptz)
returns table (patient_id uuid, latest_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.patient_id, max(x.at) from (
    select r.patient_id, r.created_at as at from public.results r where r.created_at > _since and r.created_at <= _until
    union all
    select n.patient_id, n.signed_at from public.clinical_notes n where n.status = 'signed' and n.archived_at is null and n.signed_at > _since and n.signed_at <= _until
  ) x
  join public.patient_profiles p on p.id = x.patient_id and p.archived_at is null
  group by x.patient_id
  order by max(x.at), x.patient_id;
$$;

-- A batch sent to Anthropic, and an entry in the activity log saying what went: which patients'
-- records, or how many notes for the digest. Never their content.
create function private.save_ai_batch(_batch text, _kind text, _model text, _week date, _notes integer, _context jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.ai_batches (batch_id, kind, model, week_start, notes_read, context) values (_batch, _kind, _model, _week, _notes, coalesce(_context, '{}'));
  insert into public.audit_log (actor_id, action, entity, metadata)
  values (null, 'sent_to_assistant', 'clinic', jsonb_build_object(
    'kind', case when _kind = 'review' then 'overnight_review' else 'weekly_digest' end,
    'service', 'anthropic', 'model', left(_model, 60), 'batch', left(_batch, 200),
    'patients', case when _kind = 'review' then (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(coalesce(_context, '{}')) k) end,
    'notes', _notes));
end;
$$;

create function private.open_ai_batches()
returns table (batch_id text, kind text, model text, week_start date, notes_read integer, context jsonb, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select b.batch_id, b.kind, b.model, b.week_start, b.notes_read, b.context, b.created_at from private.ai_batches b where b.collected_at is null order by b.created_at; $$;

create function private.close_ai_batch(_batch text)
returns void language sql security definer set search_path = ''
as $$ update private.ai_batches set collected_at = now() where batch_id = _batch; $$;

-- The nightly job reaches these through public wrappers, for the service role only.
create function public.save_rule_flags(_patient uuid, _flags jsonb) returns void language sql security invoker set search_path = ''
as $$ select private.save_rule_flags(_patient, _flags); $$;
create function public.save_overnight_review(_patient uuid, _model text, _items jsonb) returns uuid language sql security invoker set search_path = ''
as $$ select private.save_overnight_review(_patient, _model, _items); $$;
create function public.save_note_digest(_week date, _notes integer, _model text, _items jsonb) returns void language sql security invoker set search_path = ''
as $$ select private.save_note_digest(_week, _notes, _model, _items); $$;
create function public.take_research_snapshot() returns integer language sql security invoker set search_path = ''
as $$ select private.take_research_snapshot(); $$;
create function public.intelligence_since(_job text) returns timestamptz language sql stable security invoker set search_path = ''
as $$ select private.intelligence_since(_job); $$;
create function public.intelligence_done(_job text, _until timestamptz) returns void language sql security invoker set search_path = ''
as $$ select private.intelligence_done(_job, _until); $$;
create function public.patients_with_news(_since timestamptz, _until timestamptz) returns table (patient_id uuid, latest_at timestamptz) language sql stable security invoker set search_path = ''
as $$ select * from private.patients_with_news(_since, _until); $$;
create function public.save_ai_batch(_batch text, _kind text, _model text, _week date, _notes integer, _context jsonb) returns void language sql security invoker set search_path = ''
as $$ select private.save_ai_batch(_batch, _kind, _model, _week, _notes, _context); $$;
create function public.open_ai_batches() returns table (batch_id text, kind text, model text, week_start date, notes_read integer, context jsonb, created_at timestamptz) language sql stable security invoker set search_path = ''
as $$ select * from private.open_ai_batches(); $$;
create function public.close_ai_batch(_batch text) returns void language sql security invoker set search_path = ''
as $$ select private.close_ai_batch(_batch); $$;

-- Grants -------------------------------------------------------------------------------------------------------

revoke all on function
  private.save_rule_flags(uuid, jsonb), public.save_rule_flags(uuid, jsonb),
  private.set_record_flag_status(uuid, text), public.set_record_flag_status(uuid, text),
  private.save_overnight_review(uuid, text, jsonb), public.save_overnight_review(uuid, text, jsonb),
  private.save_note_digest(date, integer, text, jsonb), public.save_note_digest(date, integer, text, jsonb),
  private.take_research_snapshot(), public.take_research_snapshot(),
  private.review_feedback_summary(), public.review_feedback_summary(),
  private.research_first_seen(), public.research_first_seen(),
  private.intelligence_since(text), public.intelligence_since(text),
  private.intelligence_done(text, timestamptz), public.intelligence_done(text, timestamptz),
  private.patients_with_news(timestamptz, timestamptz), public.patients_with_news(timestamptz, timestamptz),
  private.save_ai_batch(text, text, text, date, integer, jsonb), public.save_ai_batch(text, text, text, date, integer, jsonb),
  private.open_ai_batches(), public.open_ai_batches(),
  private.close_ai_batch(text), public.close_ai_batch(text)
  from public, anon, authenticated;

grant execute on function
  private.set_record_flag_status(uuid, text), public.set_record_flag_status(uuid, text),
  private.review_feedback_summary(), public.review_feedback_summary(),
  private.research_first_seen(), public.research_first_seen()
  to authenticated;

grant execute on function
  private.save_rule_flags(uuid, jsonb), public.save_rule_flags(uuid, jsonb),
  private.save_overnight_review(uuid, text, jsonb), public.save_overnight_review(uuid, text, jsonb),
  private.save_note_digest(date, integer, text, jsonb), public.save_note_digest(date, integer, text, jsonb),
  private.take_research_snapshot(), public.take_research_snapshot(),
  private.review_feedback_summary(), public.review_feedback_summary(),
  private.intelligence_since(text), public.intelligence_since(text),
  private.intelligence_done(text, timestamptz), public.intelligence_done(text, timestamptz),
  private.patients_with_news(timestamptz, timestamptz), public.patients_with_news(timestamptz, timestamptz),
  private.save_ai_batch(text, text, text, date, integer, jsonb), public.save_ai_batch(text, text, text, date, integer, jsonb),
  private.open_ai_batches(), public.open_ai_batches(),
  private.close_ai_batch(text), public.close_ai_batch(text)
  to service_role;
