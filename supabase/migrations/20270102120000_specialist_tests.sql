-- Specialist tests under Labs (Dr Schoeman, 16 and 17 December 2026).
--
-- Functional medicine investigations do not show in the blood results: gut tests from GutMap (gut
-- microbiome, food sensitivities, gut DNA, and methylation from January 2027), and the many tests from
-- Regenerus and Nordic Laboratories (gut, oral and vaginal microbiome, DUTCH, mycotoxins, environmental
-- toxins, DNA). The team tracks each one from ordering to the report, so nothing awaited is forgotten.
-- The report itself stays a specialist test report on the record (documents.report_type); a test links
-- to it once it arrives. Ordering from the providers' catalogues comes later, when their APIs allow.
--
-- Also: the six-month invitation from the admin pipeline (20261231120000) skips patients whose account
-- is suspended or whose record is archived, and anyone invited in the last 90 days (S-522, S-523).

-- 1. Specialist tests ---------------------------------------------------------------------------------

create table public.specialist_tests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  provider text not null check (provider in ('gutmap', 'regenerus', 'nordic', 'other')),
  provider_name text check (char_length(btrim(provider_name)) between 1 and 120),
  category text not null check (category in ('gut', 'dna', 'microbiome', 'hormones', 'mycotoxins', 'environmental', 'other')),
  test_name text not null check (char_length(btrim(test_name)) between 1 and 160),
  status text not null default 'ordered' check (status in ('ordered', 'kit_sent', 'sample_sent', 'results_in', 'reviewed', 'cancelled')),
  ordered_on date not null default private.london_today(),
  kit_sent_at timestamptz,
  sample_sent_at timestamptz,
  results_at timestamptz,
  reviewed_at timestamptz,
  report_document_id uuid references public.documents (id) on delete restrict,
  notes text check (char_length(notes) <= 1000),
  created_by uuid not null references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint specialist_tests_other_provider check ((provider = 'other') = (provider_name is not null))
);
comment on table public.specialist_tests is 'Functional medicine investigations (GutMap, Regenerus, Nordic and others), tracked from ordering to the report. Staff only; the patient sees the report once it is shared. Archived, never deleted.';
comment on column public.specialist_tests.status is 'ordered, kit_sent, sample_sent, results_in, reviewed or cancelled. The matching time is kept when it changes.';
comment on column public.specialist_tests.report_document_id is 'The specialist test report on the same record, once it arrives.';
comment on column public.specialist_tests.notes is 'Admin notes for the team, such as a courier reference. Never shown to the patient.';
create index specialist_tests_patient_idx on public.specialist_tests (patient_id);
create index specialist_tests_open_idx on public.specialist_tests (status, ordered_on) where archived_at is null;
create index specialist_tests_created_by_idx on public.specialist_tests (created_by);
create index specialist_tests_report_idx on public.specialist_tests (report_document_id);

-- Keeps the times in step with the status, and the report on the same record.
create function private.specialist_test_checks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.archived_at is not null then
    raise exception 'An archived test is not changed.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.archived_at is distinct from old.archived_at then
    new.archived_at := now();
  end if;
  if new.report_document_id is not null
    and (tg_op = 'INSERT' or new.report_document_id is distinct from old.report_document_id)
    and not exists (
    select 1 from public.documents d
    where d.id = new.report_document_id and d.patient_id = new.patient_id and d.archived_at is null and d.report_type is not null
  ) then
    raise exception 'That is not a specialist test report on this patient''s record.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if new.patient_id <> old.patient_id or new.created_by <> old.created_by or new.created_at <> old.created_at then
      raise exception 'A test stays on the record it was added to.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      if new.status = 'kit_sent' and new.kit_sent_at is null then new.kit_sent_at := now(); end if;
      if new.status = 'sample_sent' and new.sample_sent_at is null then new.sample_sent_at := now(); end if;
      if new.status = 'results_in' and new.results_at is null then new.results_at := now(); end if;
      if new.status = 'reviewed' then
        new.results_at := coalesce(new.results_at, now());
        new.reviewed_at := coalesce(new.reviewed_at, now());
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.specialist_test_checks() from public, anon, authenticated;

create trigger specialist_tests_checks before insert or update on public.specialist_tests
  for each row execute function private.specialist_test_checks();
create trigger specialist_tests_set_updated_at before update on public.specialist_tests
  for each row execute function private.set_updated_at();
create trigger specialist_tests_write_audit_log after insert or update or delete on public.specialist_tests
  for each row execute function private.write_audit_log();

alter table public.specialist_tests enable row level security;
alter table public.specialist_tests force row level security;
revoke all on public.specialist_tests from public, anon, authenticated;
grant select on public.specialist_tests to authenticated;
grant insert (patient_id, provider, provider_name, category, test_name, ordered_on, notes, created_by) on public.specialist_tests to authenticated;
grant update (status, test_name, notes, report_document_id, archived_at) on public.specialist_tests to authenticated;

create policy "Clinical staff, PAs and admins who can open the record read its specialist tests" on public.specialist_tests
  for select to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('health_coach'))
      or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  );
create policy "Doctors, nurses, PAs and admins add specialist tests, as themselves" on public.specialist_tests
  for insert to authenticated
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
    and created_by = (select private.my_staff_id())
  );
create policy "Doctors, nurses, PAs and admins update specialist tests" on public.specialist_tests
  for update to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  )
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  );

-- Only a doctor marks a test reviewed, or moves a reviewed test back: it means the report has been read.
create function private.specialist_test_review_by_doctor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and 'reviewed' in (new.status, old.status) and not (select private.has_role('doctor')) then
    raise exception 'Only a doctor marks a specialist test as reviewed, or moves it back.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.specialist_test_review_by_doctor() from public, anon, authenticated;
create trigger specialist_tests_review_by_doctor before update on public.specialist_tests
  for each row execute function private.specialist_test_review_by_doctor();

-- 2. Six-month invitation: who is never tagged ---------------------------------------------------------

create function private.pipeline_invite_exclusions()
returns table (patient_id uuid, reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.has_role('admin')) or (select private.has_role('pa'))) then
    raise exception 'Only PAs and admins use the admin pipeline.' using errcode = '42501';
  end if;
  return query
    select pp.id, 'inactive'::text
    from public.patient_profiles pp
    left join public.profiles p on p.id = pp.user_id
    where pp.archived_at is not null or p.status = 'suspended'
    union
    select a.entity_id, 'recently_invited'::text
    from public.audit_log a
    where a.entity = 'patient_profiles' and a.action = 'tagged'
      and a.metadata ->> 'tag' = 'not-seen-6-months'
      and a.created_at > now() - interval '90 days'
      and a.entity_id is not null;
end;
$$;
comment on function private.pipeline_invite_exclusions() is 'Patients the six-month invitation skips: suspended or archived, or invited in the last 90 days. PAs and admins.';
create function public.pipeline_invite_exclusions()
returns table (patient_id uuid, reason text)
language sql stable security invoker set search_path = ''
as $$ select * from private.pipeline_invite_exclusions(); $$;
revoke all on function private.pipeline_invite_exclusions(), public.pipeline_invite_exclusions() from public, anon, authenticated;
grant execute on function private.pipeline_invite_exclusions(), public.pipeline_invite_exclusions() to authenticated;
