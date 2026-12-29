-- Appointment formats and follow-up kinds (Dr Schoeman's review of 29 December 2026).
-- Ids from supabase/seed.sql: Gina (doctor) b..01, Priya (PA) a..03, an admin a..06, patients d..01 and d..02,
-- places c..01 (Harley Street, a clinic) and c..03 (Virtual).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create schema t;
create function t.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
create function t.run(_user uuid, _sql text) returns int language plpgsql as $$
declare affected int;
begin
  perform t.become(_user);
  execute _sql;
  get diagnostics affected = row_count;
  reset role;
  return affected;
end;
$$;
create function t.at(_days int, _time time) returns timestamptz language sql as $$
  select (((now() at time zone 'Europe/London')::date + _days)::timestamp + _time) at time zone 'Europe/London';
$$;

-- An admin makes two types: one in person or by video, one by telephone or video asking what it is for.
select is(t.run('a0000000-0000-4000-8000-000000000006', $q$
  insert into public.appointment_types (name, duration_min, location_kind, formats)
  values ('Consultation', 60, 'video', array['in_person', 'video']::public.appointment_format[]),
         ('Follow-up', 15, 'clinic', array['phone', 'video']::public.appointment_format[])$q$), 2, 'an admin adds types with formats');
-- Fixed ids, so the rest of the file can name them.
update public.appointment_types set id = 'a7000000-0000-4000-8000-0000000000a1' where name = 'Consultation';
update public.appointment_types set id = 'a7000000-0000-4000-8000-0000000000a2' where name = 'Follow-up';
select is((select location_kind::text from public.appointment_types where id = 'a7000000-0000-4000-8000-0000000000a1'), 'clinic', 'a type''s place follows its first format (in person is a clinic)');
select is((select location_kind::text from public.appointment_types where id = 'a7000000-0000-4000-8000-0000000000a2'), 'video', 'and a telephone first format is held remotely');
select is(t.run('a0000000-0000-4000-8000-000000000006', $q$
  update public.appointment_types set subtypes = array['functional_medicine', 'hormones']
  where id = 'a7000000-0000-4000-8000-0000000000a2'$q$), 1, 'an admin lists the kinds of follow-up');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000006', $q$update public.appointment_types set subtypes = array['anything'] where id = 'a7000000-0000-4000-8000-0000000000a2'$q$) $$,
  '23514', null, 'only the known kinds can be listed');

-- A type made the old way, with a place only, gets its format from it.
select is(t.run('a0000000-0000-4000-8000-000000000006', $q$insert into public.appointment_types (name, duration_min, location_kind) values ('Old way', 30, 'video')$q$), 1, 'a type made with a place only is accepted');
update public.appointment_types set id = 'a7000000-0000-4000-8000-0000000000a3' where name = 'Old way';
select is((select formats::text from public.appointment_types where id = 'a7000000-0000-4000-8000-0000000000a3'), '{video}', 'and takes its format from the place');

-- Gina works every day, 9 to 5, anywhere.
insert into public.clinician_availability (staff_id, weekday, start_time, end_time)
  select 'b0000000-0000-4000-8000-000000000001', d, '09:00', '17:00' from generate_series(1, 7) d;

-- Patients cannot change types.
select is(t.run('a0000000-0000-4000-8000-000000000011', $q$update public.appointment_types set formats = array['phone']::public.appointment_format[] where id = 'a7000000-0000-4000-8000-0000000000a1'$q$), 0, 'a patient cannot change the formats of a type');

-- Booking in person takes a clinic place; telephone and video take the virtual one.
select lives_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a1', t.at(11, '10:00'), 'c0000000-0000-4000-8000-000000000001', 'in_person')) $$,
  'a PA books an in-person appointment at a clinic');
select is((select format::text from public.appointments where appointment_type_id = 'a7000000-0000-4000-8000-0000000000a1'), 'in_person', 'the format is saved');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a1', t.at(12, '10:00'), 'c0000000-0000-4000-8000-000000000003', 'in_person')) $$,
  '22023', null, 'in person at the virtual place is refused');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a1', t.at(12, '10:00'), 'c0000000-0000-4000-8000-000000000001', 'video')) $$,
  '22023', null, 'video at a clinic place is refused');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a1', t.at(12, '10:00'), null, 'phone')) $$,
  '22023', 'That appointment is not offered in that way.', 'a format the type does not offer is refused');

-- The kind of follow-up: asked where the type lists them, refused where it does not.
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a2', t.at(13, '10:00'), null, 'phone')) $$,
  '22023', 'Choose what the follow-up is for.', 'a follow-up without its kind is refused');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a2', t.at(13, '10:00'), null, 'phone', 'combined')) $$,
  '22023', 'Choose what the follow-up is for.', 'a kind the type does not list is refused');
select lives_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a2', t.at(13, '10:00'), null, 'phone', 'hormones')) $$,
  'a telephone follow-up with its kind is booked');
select is((select format::text || '/' || subtype from public.appointments where appointment_type_id = 'a7000000-0000-4000-8000-0000000000a2'), 'phone/hormones', 'the format and the kind are saved');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a1', t.at(14, '10:00'), null, 'video', 'hormones')) $$,
  '22023', 'That appointment does not ask what it is for.', 'a kind on a type that does not ask is refused');

-- Without a format, the type's usual one is used (bookings made the old way keep working).
select lives_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a3', t.at(15, '10:00'))) $$,
  'a booking with no format is accepted');
select is((select format::text from public.appointments where appointment_type_id = 'a7000000-0000-4000-8000-0000000000a3'), 'video', 'and takes the type''s usual format');


-- In person needs a place when there is more than one clinic (the seed has two).
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a1', t.at(17, '10:00'), null, 'in_person')) $$,
  '22023', 'Choose where you would like to be seen.', 'an in-person booking with no place is refused where there is a choice of clinics');

-- A type must keep at least one known format.
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000006', $q$insert into public.appointment_types (name, duration_min, location_kind, formats) values ('Broken', 30, 'video', array[null]::public.appointment_format[])$q$) $$,
  '23514', null, 'a list of formats with an empty entry is refused');

-- A move keeps the way the booking is held.
select lives_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.book_appointment(%L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-0000000000a1', t.at(16, '10:00'), 'c0000000-0000-4000-8000-000000000003', 'video')) $$,
  'a video booking of a type that is also offered in person is made');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.move_appointment(%L, %L, %L, %L)', (select id from public.appointments where patient_id = 'd0000000-0000-4000-8000-000000000002' and format = 'video'), 'b0000000-0000-4000-8000-000000000001', t.at(16, '12:00'), 'c0000000-0000-4000-8000-000000000001')) $$,
  '22023', 'That location does not suit this appointment.', 'a video booking cannot be moved onto a clinic');
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.move_appointment(%L, %L, %L, %L)', (select id from public.appointments where format = 'in_person'), 'b0000000-0000-4000-8000-000000000001', t.at(11, '13:00'), 'c0000000-0000-4000-8000-000000000003')) $$,
  '22023', 'That location does not suit this appointment.', 'an in-person booking cannot be moved to the virtual place');
select lives_ok($$ select t.run('a0000000-0000-4000-8000-000000000003',
  format('select public.move_appointment(%L, %L, %L, %L)', (select id from public.appointments where format = 'in_person'), 'b0000000-0000-4000-8000-000000000001', t.at(11, '13:00'), 'c0000000-0000-4000-8000-000000000002')) $$,
  'an in-person booking can be moved to another clinic');

-- Nobody signed out calls either function; the online one is for the server only.
select ok(not has_function_privilege('anon', 'public.book_appointment(uuid, uuid, uuid, timestamptz, uuid, public.appointment_format, text)', 'execute'), 'nobody signed out books');
select ok(not has_function_privilege('authenticated', 'public.book_online(uuid, uuid, timestamptz, uuid, text, text, date, text, text, public.appointment_format, text)', 'execute'), 'a signed-in person does not call the online booking directly');

select * from finish();
rollback;
