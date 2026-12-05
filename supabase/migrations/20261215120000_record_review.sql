-- Reviewing a whole record (Dr Schoeman, 5 December 2026): "my mission is to defragment patient data",
-- because trends missed over years cost patients decades. A doctor can ask Claude to read the whole
-- record and list what is worth a closer look, each point citing the results or notes behind it.
--
--   1. The assistant log gains a new kind, 'review_record', for doctors only.
--   2. Each review is kept, so the doctor (and the next doctor) sees it without asking again. A review
--      is saved only through save_record_review, straight after the use is logged, so nobody can
--      write a "review" by hand. It is never changed; a newer one replaces it on screen.
--   3. Doctors mark each point "useful" or "not relevant". Only counts of these are ever looked at
--      across patients, to learn which kinds of point help.

-- 1. The assistant log ----------------------------------------------------------------------------------

create or replace function private.log_ai_use(_kind text, _patient uuid, _model text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  role_held public.app_role;
begin
  if actor is null or private.my_staff_id() is null then
    raise exception 'Only the clinic team uses the assistant.' using errcode = '42501';
  end if;
  if _kind not in ('ask_record', 'ask_panel', 'ask_library', 'suggest_follow_up', 'review_record') then
    raise exception 'That is not a use of the assistant.' using errcode = '22023';
  end if;
  if _kind <> 'ask_library' and not private.is_clinician() then
    raise exception 'Only doctors, nurses and longevity coaches ask about patients.' using errcode = '42501';
  end if;
  if _kind = 'review_record' and not (select private.has_role('doctor')) then
    raise exception 'Only doctors review a whole record with the assistant.' using errcode = '42501';
  end if;
  if _patient is not null and not private.in_scope(_patient) then
    raise exception 'You cannot open this record.' using errcode = '42501';
  end if;
  select r.role into role_held from public.user_roles r
  where r.user_id = actor and r.role in ('doctor', 'nurse', 'pa', 'health_coach', 'admin')
  order by array_position(array['doctor', 'nurse', 'pa', 'health_coach', 'admin']::public.app_role[], r.role) limit 1;
  insert into public.audit_log (actor_id, actor_role, action, entity, entity_id, metadata)
  values (actor, role_held, 'asked_assistant', case when _patient is null then 'clinic' else 'patient_profiles' end, _patient,
    jsonb_build_object('kind', _kind, 'service', 'anthropic', 'model', left(coalesce(_model, ''), 60)));
end;
$$;

-- 2. Reviews ----------------------------------------------------------------------------------------------

create table public.record_reviews (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  requested_by uuid not null references public.staff_profiles (id) on delete restrict,
  model text not null check (char_length(model) between 1 and 60),
  -- [{ "kind": "pattern" | "gap" | "link" | "check", "title": text, "detail": text, "sources": [ { "id", "label", "href" } ] }]
  items jsonb not null check (case when jsonb_typeof(items) = 'array' then jsonb_array_length(items) <= 20 and octet_length(items::text) <= 100000 else false end),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.record_reviews is 'Points worth a closer look in one patient''s whole record, written by Claude for a doctor. Suggestions only: the doctor decides. Never changed; a newer review replaces it on screen.';
create index record_reviews_patient_idx on public.record_reviews (patient_id, created_at desc);
create index record_reviews_requested_by_idx on public.record_reviews (requested_by);
create trigger record_reviews_write_audit_log after insert or update or delete on public.record_reviews
  for each row execute function private.write_audit_log();

alter table public.record_reviews enable row level security;
alter table public.record_reviews force row level security;
revoke all on table public.record_reviews from public, anon, authenticated, service_role;
grant select on public.record_reviews to authenticated;

create policy "Doctors read reviews of records they can open" on public.record_reviews
  for select to authenticated
  using ((select private.has_role('doctor')) and private.in_scope(patient_id));

-- Saving a review: only by the doctor who logged a review of this record in the last ten minutes.
create function private.save_record_review(_patient uuid, _model text, _items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  staff uuid := private.my_staff_id();
  saved uuid;
begin
  if actor is null or staff is null or not (select private.has_role('doctor')) or not private.in_scope(_patient) then
    raise exception 'Only a doctor who can open this record saves a review of it.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.audit_log a
    where a.actor_id = actor and a.action = 'asked_assistant' and a.entity_id = _patient
      and a.metadata ->> 'kind' = 'review_record' and a.created_at > now() - interval '10 minutes'
  ) then
    raise exception 'A review is saved only straight after the assistant wrote it.' using errcode = '42501';
  end if;
  insert into public.record_reviews (patient_id, requested_by, model, items)
  values (_patient, staff, _model, _items)
  returning id into saved;
  return saved;
end;
$$;
create function public.save_record_review(_patient uuid, _model text, _items jsonb)
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_record_review(_patient, _model, _items); $$;

revoke all on function private.save_record_review(uuid, text, jsonb), public.save_record_review(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function private.save_record_review(uuid, text, jsonb), public.save_record_review(uuid, text, jsonb) to authenticated;

-- 3. Feedback on each point -----------------------------------------------------------------------------------

create table public.record_review_feedback (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.record_reviews (id) on delete restrict,
  item_no smallint not null check (item_no between 0 and 19),
  verdict text not null check (verdict in ('useful', 'not_relevant')),
  staff_id uuid not null references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (review_id, item_no, staff_id)
);
comment on table public.record_review_feedback is 'A doctor''s verdict on one point of a record review: useful or not relevant. Looked at across patients only as counts.';
create index record_review_feedback_staff_idx on public.record_review_feedback (staff_id);
create trigger record_review_feedback_set_updated_at before update on public.record_review_feedback
  for each row execute function private.set_updated_at();
create trigger record_review_feedback_write_audit_log after insert or update or delete on public.record_review_feedback
  for each row execute function private.write_audit_log();

alter table public.record_review_feedback enable row level security;
alter table public.record_review_feedback force row level security;
revoke all on table public.record_review_feedback from public, anon, authenticated, service_role;
grant select on public.record_review_feedback to authenticated;
grant insert (review_id, item_no, verdict, staff_id) on public.record_review_feedback to authenticated;
grant update (verdict) on public.record_review_feedback to authenticated;

create policy "Doctors read feedback on reviews they can read" on public.record_review_feedback
  for select to authenticated
  using (
    (select private.has_role('doctor'))
    and exists (select 1 from public.record_reviews r where r.id = review_id and private.in_scope(r.patient_id))
  );
create policy "Doctors give their own feedback" on public.record_review_feedback
  for insert to authenticated
  with check (
    (select private.has_role('doctor'))
    and staff_id = (select private.my_staff_id())
    and exists (
      select 1 from public.record_reviews r
      where r.id = review_id and private.in_scope(r.patient_id) and item_no < jsonb_array_length(r.items)
    )
  );
create policy "Doctors change their own feedback" on public.record_review_feedback
  for update to authenticated
  using (
    (select private.has_role('doctor'))
    and staff_id = (select private.my_staff_id())
    and exists (select 1 from public.record_reviews r where r.id = review_id and private.in_scope(r.patient_id))
  )
  with check (
    (select private.has_role('doctor'))
    and staff_id = (select private.my_staff_id())
    and exists (select 1 from public.record_reviews r where r.id = review_id and private.in_scope(r.patient_id))
  );
