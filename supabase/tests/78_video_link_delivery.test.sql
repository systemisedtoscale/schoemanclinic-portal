-- Joining links made after the booking: saved only for the booking as it was read, sent once, and cleared by
-- a move or a cancellation. Ids from supabase/seed.sql: doctors b..01 (account a..01) and b..02, patient d..01.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- Only the server.
select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot call ' || f)
from unnest(array['anon', 'authenticated']) r,
  unnest(array[
    'public.video_links_waiting(uuid, integer)', 'public.save_video_link(uuid, uuid, timestamptz, text, text)',
    'public.claim_video_link(uuid, uuid, timestamptz, text)', 'public.mark_video_link_sent(uuid, text)', 'public.clear_calendar_event(uuid, text)',
    'private.video_links_waiting(uuid, integer)', 'private.save_video_link(uuid, uuid, timestamptz, text, text)',
    'private.claim_video_link(uuid, uuid, timestamptz, text)', 'private.mark_video_link_sent(uuid, text)', 'private.clear_calendar_event(uuid, text)'
  ]) f;
select ok(has_function_privilege('service_role', f, 'execute'), 'the server can call ' || f)
from unnest(array[
  'public.video_links_waiting(uuid, integer)', 'public.save_video_link(uuid, uuid, timestamptz, text, text)',
  'public.claim_video_link(uuid, uuid, timestamptz, text)', 'public.mark_video_link_sent(uuid, text)', 'public.clear_calendar_event(uuid, text)'
]) f;
select ok(not has_column_privilege('authenticated', 'public.appointments', 'video_link_sent_at', 'update'), 'no one changes when a link was sent');

create schema t;
create function t.id(_n int) returns uuid language sql immutable as $$ select ('f8000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
-- now() is fixed inside the test, so the times below compare exactly.
create function t.save(_n int, _clinician text default 'b0000000-0000-4000-8000-000000000001', _start timestamptz default now() + interval '5 days', _link text default 'https://meet.google.com/abc-defg-hij')
returns boolean language sql as $$ select public.save_video_link(t.id(_n), _clinician::uuid, _start, 'event' || _n, _link) $$;
grant usage on schema t to service_role;
grant execute on all functions in schema t to service_role;

insert into public.appointments (id, patient_id, clinician_id, starts_at, duration_min, type, status, source, format, created_at)
select t.id(n), 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', now() + interval '5 days', 30, 'Follow-up',
  (case n when 2 then 'cancelled' when 3 then 'completed' when 4 then 'no_show' when 5 then 'confirmed' else 'booked' end)::public.appt_status,
  (case n when 6 then 'semble' else 'clinic_hub' end)::public.appt_source,
  (case n when 8 then 'in_person' when 9 then null else 'video' end)::public.appointment_format,
  case n when 10 then now() else now() - interval '1 day' end
from generate_series(1, 12) n;

-- What is waiting.
create function t.waiting() returns setof uuid language sql as $$ select appointment_id from public.video_links_waiting(null, 1000) $$;
grant execute on function t.waiting() to service_role;
set local role service_role;
select ok(t.id(1) in (select t.waiting()), 'a video booking with no link is waiting');
select ok(t.id(5) in (select t.waiting()), 'so is a confirmed one');
select is((select count(*)::int from t.waiting() w where w in (t.id(2), t.id(3), t.id(4))), 0, 'cancelled, completed and missed ones are not');
select ok(t.id(6) not in (select t.waiting()), 'nor one from another system');
select ok(t.id(8) not in (select t.waiting()), 'nor one in person');
select ok(t.id(9) not in (select t.waiting()), 'nor one with no format, place or type that says video');
select ok(t.id(10) not in (select t.waiting()), 'nor one booked in the last ten minutes');
select is((select count(*)::int from public.video_links_waiting(null, 1)), 1, 'the limit holds');
select cmp_ok((select total from public.video_links_waiting(null, 1)), '>', 1::bigint, 'and the total counts past it');
select is((select count(*)::int from public.video_links_waiting('a0000000-0000-4000-8000-000000000002', 1000) where appointment_id = t.id(1)), 0, 'asked for one clinician, others are left out');

-- Saving: every condition.
select is(t.save(2), false, 'a cancelled booking is not given a link');
select is(t.save(3), false, 'nor a completed one');
select is(t.save(4), false, 'nor a missed one');
select is(t.save(6), false, 'nor one from another system');
select is(t.save(1, 'b0000000-0000-4000-8000-000000000002'), false, 'nor one now with another clinician');
select is(t.save(1, null), false, 'nor with no clinician named');
select is(t.save(1, _start => now() + interval '6 days'), false, 'nor one now at another time');
select is(public.save_video_link(gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', now(), 'event', null), false, 'nor one that does not exist');
select throws_ok($$ select t.save(1, _link => 'https://meet.google.com.evil.example/abc') $$, '22023', null, 'only a Google Meet link');
select throws_ok($$ select public.save_video_link(t.id(1), 'b0000000-0000-4000-8000-000000000001', now(), ' ', null) $$, '22023', null, 'only with its event');
reset role;
select is((select count(*)::int from public.appointments where id in (select t.id(n) from generate_series(1, 12) n) and (video_link is not null or external_id is not null)), 0, 'nothing was written by any of these');
set local role service_role;
select is(t.save(11, _link => null), true, 'an event without a call is kept');
select is(t.save(11), true, 'and its link can follow');
select is(t.save(1), true, 'a booking as it was read is given the link');
select is(t.save(1), false, 'once: one that has a link is left alone');
select is(t.save(5), true, 'a confirmed booking too');
reset role;
select is((select external_id || ' ' || video_link || ' ' || (video_link_sent_at is null)::text from public.appointments where id = t.id(1)), 'event1 https://meet.google.com/abc-defg-hij true', 'with its event, and not yet sent');

-- Sending once.
set local role service_role;
select is(public.claim_video_link(t.id(1), 'b0000000-0000-4000-8000-000000000001', now() + interval '5 days', 'https://meet.google.com/abc-defg-hij'), false, 'a link saved just now belongs to the run that saved it');
select ok(t.id(1) not in (select t.waiting()), 'and is not listed for another');
reset role;
update public.appointments set synced_at = now() - interval '11 minutes' where id = t.id(1);
set local role service_role;
select ok(t.id(1) in (select t.waiting()), 'left unsent, it is listed again');
select is(public.claim_video_link(t.id(1), 'b0000000-0000-4000-8000-000000000001', now() + interval '6 days', 'https://meet.google.com/abc-defg-hij'), false, 'not taken at another time');
select is(public.claim_video_link(t.id(1), 'b0000000-0000-4000-8000-000000000001', now() + interval '5 days', 'https://meet.google.com/abc-defg-hij'), true, 'and can be taken');
select is(public.claim_video_link(t.id(1), 'b0000000-0000-4000-8000-000000000001', now() + interval '5 days', 'https://meet.google.com/abc-defg-hij'), false, 'by one run only');
select lives_ok($$ select public.mark_video_link_sent(t.id(1), 'https://meet.google.com/old-link') $$, 'marking a link since replaced');
reset role;
select ok((select video_link_sent_at is null from public.appointments where id = t.id(1)), 'marks nothing');
set local role service_role;
select lives_ok($$ select public.mark_video_link_sent(t.id(1), 'https://meet.google.com/abc-defg-hij') $$, 'marking the link it has');
reset role;
update public.appointments set synced_at = null where id = t.id(1);
select ok((select video_link_sent_at is not null from public.appointments where id = t.id(1)), 'records it');
set local role service_role;
select ok(t.id(1) not in (select t.waiting()), 'and it is not sent again');
reset role;

-- A move or a cancellation clears the link; another change does not.
update public.appointments set duration_min = 45, status = 'confirmed' where id = t.id(1);
select ok((select video_link is not null and video_link_sent_at is not null from public.appointments where id = t.id(1)), 'confirming a booking keeps its link');
update public.appointments set starts_at = now() + interval '7 days' where id = t.id(1);
select ok((select video_link is null and video_link_sent_at is null and synced_at = now() and external_id = 'event1' from public.appointments where id = t.id(1)), 'a move clears it and keeps the event to remove');
update public.appointments set clinician_id = 'b0000000-0000-4000-8000-000000000002' where id = t.id(5);
select ok((select video_link is null from public.appointments where id = t.id(5)), 'so does another clinician');
update public.appointments set status = 'cancelled' where id = t.id(11);
select ok((select video_link is null from public.appointments where id = t.id(11)), 'and a cancellation');

-- Letting go of an event.
set local role service_role;
select lives_ok($$ select public.clear_calendar_event(t.id(1), 'another') $$, 'another event''s id');
reset role;
select is((select external_id from public.appointments where id = t.id(1)), 'event1', 'clears nothing');
set local role service_role;
select lives_ok($$ select public.clear_calendar_event(t.id(1), 'event1') $$, 'its own');
reset role;
select is((select external_id from public.appointments where id = t.id(1)), null, 'is cleared');

-- An archived patient is left out.
set local role service_role;
select ok(t.id(12) in (select t.waiting()), 'a patient with the clinic is listed');
reset role;
update public.patient_profiles set archived_at = now() where id = 'd0000000-0000-4000-8000-000000000001';
set local role service_role;
select ok(t.id(12) not in (select t.waiting()), 'an archived one is not');
reset role;

select * from finish();
rollback;
