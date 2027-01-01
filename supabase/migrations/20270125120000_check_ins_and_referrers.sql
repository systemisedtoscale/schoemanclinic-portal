-- Scheduled check-ins, and who referred a patient (Dr Schoeman, 30 December 2026).
--
--   1. patient_check_ins: at a consultation a clinician writes a personal message, sent to the patient some weeks
--      later by the daily job. The words are fixed once saved: a check-in is cancelled and written again, never
--      edited. Each is claimed before it is sent, so a run cut short never sends one twice.
--   2. patient_referrers: who sent a patient to the clinic, another patient or some other source. Kept by doctors,
--      PAs and admins. Patients never see it: that someone is a patient is private, even from the person they sent.

-- 1. Check-ins --------------------------------------------------------------------------------------------------

create table public.patient_check_ins (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  written_by uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  send_on date not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  claimed_at timestamptz,
  finished_at timestamptz,
  sent boolean,
  constraint patient_check_ins_cancelled_or_claimed check (cancelled_at is null or claimed_at is null),
  constraint patient_check_ins_finished_has_outcome check ((finished_at is null) = (sent is null)),
  constraint patient_check_ins_finished_was_claimed check (finished_at is null or claimed_at is not null)
);
comment on table public.patient_check_ins is 'Messages a clinician writes at a consultation, sent to the patient weeks later. Cancelled, never edited or deleted.';
comment on column public.patient_check_ins.claimed_at is 'When the daily job took it to send. Set once, so it is never sent twice; with no outcome, the send was cut short.';
comment on column public.patient_check_ins.sent is 'Whether the email was accepted for sending.';
create index patient_check_ins_patient_idx on public.patient_check_ins (patient_id, send_on);
create index patient_check_ins_written_by_idx on public.patient_check_ins (written_by);
create index patient_check_ins_due_idx on public.patient_check_ins (send_on) where cancelled_at is null and claimed_at is null;
create trigger patient_check_ins_write_audit_log after insert or update or delete on public.patient_check_ins
  for each row execute function private.write_audit_log();

alter table public.patient_check_ins enable row level security;
alter table public.patient_check_ins force row level security;
revoke all on table public.patient_check_ins from public, anon, authenticated, service_role;
grant select on public.patient_check_ins to authenticated;
grant insert (patient_id, body, send_on) on public.patient_check_ins to authenticated;
grant update (cancelled_at) on public.patient_check_ins to authenticated;

create policy "Staff in scope read check-ins" on public.patient_check_ins
  for select to authenticated
  using (private.in_scope(patient_id));
create policy "Doctors, nurses and health coaches in scope write check-ins" on public.patient_check_ins
  for insert to authenticated
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('health_coach')))
    and private.in_scope(patient_id)
    and written_by = (select auth.uid())
    and send_on > (select private.london_today())
    and send_on <= (select private.london_today()) + 190
  );
create policy "Clinicians in scope cancel check-ins not yet sent" on public.patient_check_ins
  for update to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('health_coach')))
    and private.in_scope(patient_id)
    and cancelled_at is null and claimed_at is null
  )
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('nurse')) or (select private.has_role('health_coach')))
    and private.in_scope(patient_id)
    and cancelled_at is not null and claimed_at is null
  );

create function private.claim_check_ins(_limit integer)
returns table (id uuid, patient_id uuid, written_by uuid, body text)
language sql
volatile
security definer
set search_path = ''
as $$
  -- Names the job, as the audit log refuses a server change by nobody.
  select set_config('app.system_actor', 'check-ins', true);
  update public.patient_check_ins c set claimed_at = now()
  where c.id in (
    select d.id from public.patient_check_ins d
    join public.patient_profiles p on p.id = d.patient_id
    where d.cancelled_at is null and d.claimed_at is null and p.archived_at is null
      -- Two weeks late is too late: "how are you getting on?" would no longer fit. The record then says it was not sent.
      and d.send_on between private.london_today() - 14 and private.london_today()
    order by d.send_on, d.created_at
    limit greatest(0, least(_limit, 100))
    for update of d skip locked
  )
  returning c.id, c.patient_id, c.written_by, c.body;
$$;
comment on function private.claim_check_ins(integer) is 'Service role: takes the check-ins due today or earlier, each once.';

create function private.finish_check_in(_check_in uuid, _sent boolean)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select set_config('app.system_actor', 'check-ins', true);
  update public.patient_check_ins set finished_at = now(), sent = _sent
  where id = _check_in and claimed_at is not null and finished_at is null and _sent is not null;
$$;
comment on function private.finish_check_in(uuid, boolean) is 'Service role: records whether a claimed check-in was sent.';

create function public.claim_check_ins(_limit integer)
returns table (id uuid, patient_id uuid, written_by uuid, body text)
language sql volatile security invoker set search_path = ''
as $$ select * from private.claim_check_ins(_limit); $$;
create function public.finish_check_in(_check_in uuid, _sent boolean)
returns void language sql volatile security invoker set search_path = ''
as $$ select private.finish_check_in(_check_in, _sent); $$;
revoke all on function private.claim_check_ins(integer), private.finish_check_in(uuid, boolean),
  public.claim_check_ins(integer), public.finish_check_in(uuid, boolean) from public, anon, authenticated;
grant execute on function private.claim_check_ins(integer), private.finish_check_in(uuid, boolean),
  public.claim_check_ins(integer), public.finish_check_in(uuid, boolean) to service_role;

-- 2. Who referred them ------------------------------------------------------------------------------------------

create table public.patient_referrers (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null unique references public.patient_profiles (id) on delete restrict,
  referred_by_patient_id uuid references public.patient_profiles (id) on delete restrict,
  source text check (char_length(btrim(source)) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patient_referrers_one_source check (referred_by_patient_id is null or source is null),
  constraint patient_referrers_not_themselves check (referred_by_patient_id <> patient_id)
);
comment on table public.patient_referrers is 'Who sent a patient to the clinic, checked by the team. What the patient wrote stays on their registration. Staff only.';
comment on column public.patient_referrers.source is 'Someone or something other than a patient. Both columns empty: cleared.';
create index patient_referrers_referred_by_idx on public.patient_referrers (referred_by_patient_id);
create trigger patient_referrers_set_updated_at before update on public.patient_referrers
  for each row execute function private.set_updated_at();
create trigger patient_referrers_write_audit_log after insert or update or delete on public.patient_referrers
  for each row execute function private.write_audit_log();

alter table public.patient_referrers enable row level security;
alter table public.patient_referrers force row level security;
revoke all on table public.patient_referrers from public, anon, authenticated, service_role;
grant select on public.patient_referrers to authenticated;
grant insert (patient_id, referred_by_patient_id, source) on public.patient_referrers to authenticated;
grant update (referred_by_patient_id, source) on public.patient_referrers to authenticated;

create policy "Staff in scope of both people read referrers" on public.patient_referrers
  for select to authenticated
  using (private.in_scope(patient_id) and (referred_by_patient_id is null or private.in_scope(referred_by_patient_id)));
create policy "Doctors, PAs and admins in scope record a referrer" on public.patient_referrers
  for insert to authenticated
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id) and (referred_by_patient_id is null or private.in_scope(referred_by_patient_id))
  );
create policy "Doctors, PAs and admins in scope change a referrer" on public.patient_referrers
  for update to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id) and (referred_by_patient_id is null or private.in_scope(referred_by_patient_id))
  )
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id) and (referred_by_patient_id is null or private.in_scope(referred_by_patient_id))
  );

-- 3. The Patient inbox ------------------------------------------------------------------------------------------
-- It still failed to load now and then when the database was busy: finding each person's latest message meant
-- reading every message. These hold all that step needs, so the messages themselves are not read.
create index patient_messages_latest_patient_idx on public.patient_messages (patient_id, sent_at desc)
  include (id, ghl_contact_id, channel, direction) where patient_id is not null;
create index patient_messages_latest_contact_idx on public.patient_messages (ghl_contact_id, sent_at desc)
  include (id, channel, direction) where patient_id is null;
