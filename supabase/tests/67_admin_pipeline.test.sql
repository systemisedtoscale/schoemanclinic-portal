-- The admin pipeline (18 December 2026): PAs and admins only, one stage per patient, nothing clinical beyond the
-- follow-up interval; and the six-week bloods reminder. Ids from supabase/seed.sql: Eleanor (patient) d..01,
-- account a..11; Gina (doctor) a..01; Priya (PA) a..03; admin a..06.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

select ok(not has_function_privilege('anon', 'public.admin_pipeline()', 'execute'), 'anon cannot read the pipeline');

select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select * from public.admin_pipeline() $$, '42501', 'Only PAs and admins read the admin pipeline.', 'a patient cannot read it');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select * from public.admin_pipeline() $$, '42501', 'Only PAs and admins read the admin pipeline.', 'nor can a doctor');
reset role;

select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select * from public.admin_pipeline() $$, 'a PA reads it');
select ok((select bool_and(stage in ('not_booked', 'booked', 'bloods_pending', 'seen', 'follow_up_due', 'lapsed')) from public.admin_pipeline()), 'every patient listed is in a known stage');
select is((select count(*)::int from public.admin_pipeline()), (select count(distinct patient_id)::int from public.admin_pipeline()), 'each patient once');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select lives_ok($$ select * from public.admin_pipeline() $$, 'an admin reads it');
reset role;

-- A patient whose next appointment is booked appears as booked or bloods pending.
insert into public.appointments (patient_id, starts_at, duration_min, type, status, source)
values ('d0000000-0000-4000-8000-000000000001', now() + interval '20 days', 30, 'Follow-up', 'booked', 'clinic_hub');
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select ok((select stage in ('booked', 'bloods_pending') from public.admin_pipeline() where patient_id = 'd0000000-0000-4000-8000-000000000001'), 'a patient with an appointment booked is booked, or bloods pending');
reset role;

select ok(
  exists (select 1 from pg_constraint where conname = 'appointment_reminders_kind_check' and pg_get_constraintdef(oid) like '%bloods_6_weeks%'),
  'a reminder six weeks before can be recorded'
);

-- Viewing and tagging are logged; a patient cannot log either.
select pg_temp.become('a0000000-0000-4000-8000-000000000003');
select lives_ok($$ select public.log_admin_pipeline('viewed') $$, 'a PA''s view is logged');
reset role;
select is((select count(*)::int from public.audit_log where entity = 'admin_pipeline' and actor_id = 'a0000000-0000-4000-8000-000000000003'), 1, 'in the activity log');
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select throws_ok($$ select public.log_admin_pipeline('viewed') $$, '42501', null, 'a patient cannot use it');
reset role;

select * from finish();
rollback;
