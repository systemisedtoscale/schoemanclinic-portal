-- Google Meet links on video appointments: only the server sets them, and only Meet links.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select has_column('public', 'appointments', 'video_link', 'appointments have a video link');
select ok(not has_function_privilege('authenticated', 'public.set_appointment_video_link(uuid, text)', 'execute'), 'nobody signed in sets a link');
select ok(not has_function_privilege('anon', 'public.set_appointment_video_link(uuid, text)', 'execute'), 'nor anyone signed out');
select ok(has_function_privilege('service_role', 'public.set_appointment_video_link(uuid, text)', 'execute'), 'the server does');
select ok(not has_column_privilege('authenticated', 'public.appointments', 'video_link', 'update'), 'no one changes the column directly');

select lives_ok($$ select public.set_appointment_video_link(gen_random_uuid(), 'https://meet.google.com/abc-defg-hij') $$, 'a Meet link is accepted');
select lives_ok($$ select public.set_appointment_video_link(gen_random_uuid(), null) $$, 'and clearing one');
select throws_ok($$ select public.set_appointment_video_link(gen_random_uuid(), 'http://meet.google.com/abc-defg-hij') $$, '22023', null, 'not plain http');
select throws_ok($$ select public.set_appointment_video_link(gen_random_uuid(), 'https://meet.google.com.evil.example/abc') $$, '22023', null, 'not a lookalike host');
select throws_ok($$ select public.set_appointment_video_link(gen_random_uuid(), 'https://meet.google.com/abc?x=1') $$, '22023', null, 'not with a query');
select throws_ok($$ select public.set_appointment_video_link(gen_random_uuid(), 'javascript:alert(1)') $$, '22023', null, 'not a script');
select throws_ok($$ update public.appointments set video_link = 'https://example.test/x' where id = (select id from public.appointments limit 1) $$, '23514', null, 'the column refuses anything else');

select * from finish();
rollback;
