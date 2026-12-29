-- Appointment formats and follow-up kinds (Dr Schoeman's review of 29 December 2026).
--
-- An appointment type is offered in one or more formats: in person, by video or by telephone. The
-- patient or the team picks the format when booking; an in-person booking still takes a clinic
-- location. A type can also list kinds (functional medicine, hormones, or both together), asked for
-- when booking. Existing types keep working: their format comes from the place they already had.
-- Nothing is deleted, and no table or policy loses a rule: two columns are added to each table, and
-- the two booking functions gain two optional arguments.

create type public.appointment_format as enum ('in_person', 'video', 'phone');

alter table public.appointment_types
  add column formats public.appointment_format[] not null default '{}',
  add column subtypes text[] not null default '{}',
  add constraint appointment_types_subtypes_known check (subtypes <@ array['functional_medicine', 'hormones', 'combined']);

-- Types made before this change take their format from where they were held.
update public.appointment_types set formats = case location_kind when 'clinic' then array['in_person']::public.appointment_format[] else array['video']::public.appointment_format[] end;

alter table public.appointments
  add column format public.appointment_format,
  add column subtype text,
  add constraint appointments_subtype_known check (subtype is null or subtype in ('functional_medicine', 'hormones', 'combined'));
comment on column public.appointment_types.formats is 'The ways the appointment can be held. The first is the usual one.';
comment on column public.appointment_types.subtypes is 'What a follow-up can be for, asked when booking. Empty where it is not asked.';
comment on column public.appointments.format is 'How this booking is held. Empty for bookings made before formats, which follow the type''s place.';
comment on column public.appointments.subtype is 'What a follow-up is for, where the type asks.';

-- A type with no format listed takes one from its place; with formats listed, its place follows the first.
create function private.appointment_type_formats()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if cardinality(new.formats) = 0 then
    new.formats := case new.location_kind when 'clinic' then array['in_person']::public.appointment_format[] else array['video']::public.appointment_format[] end;
  else
    new.location_kind := (case new.formats[1] when 'in_person' then 'clinic' else 'video' end)::public.location_kind;
  end if;
  return new;
end;
$$;
create trigger appointment_types_formats before insert or update on public.appointment_types
  for each row execute function private.appointment_type_formats();

-- Every type has at least one known format, once the trigger has filled an empty list.
alter table public.appointment_types
  add constraint appointment_types_formats_known check (cardinality(formats) between 1 and 3 and array_position(formats, null) is null);

grant insert (formats, subtypes) on public.appointment_types to authenticated;
grant update (formats, subtypes) on public.appointment_types to authenticated;

-- The booking functions gain two optional arguments, so each is replaced (a new signature).
drop function public.book_appointment(uuid, uuid, uuid, timestamptz, uuid);
drop function private.book_appointment(uuid, uuid, uuid, timestamptz, uuid);
drop function public.book_online(uuid, uuid, timestamptz, uuid, text, text, date, text, text);
drop function private.book_online(uuid, uuid, timestamptz, uuid, text, text, date, text, text);

CREATE FUNCTION private.book_appointment(_patient uuid, _staff uuid, _type uuid, _starts_at timestamp with time zone, _location uuid DEFAULT NULL::uuid, _format public.appointment_format DEFAULT NULL::public.appointment_format, _subtype text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := (select auth.uid());
  kind public.appointment_types;
  local_start timestamp := _starts_at at time zone 'Europe/London';
  local_end timestamp;
  as_patient boolean;
  fmt public.appointment_format;
  appt uuid;
begin
  select * into kind from public.appointment_types where id = _type and active;
  if not found then
    raise exception 'That appointment type is not available.' using errcode = '22023';
  end if;
  fmt := coalesce(_format, kind.formats[1]);
  if fmt is null or not (fmt = any (kind.formats)) then
    raise exception 'That appointment is not offered in that way.' using errcode = '22023';
  end if;
  if fmt = 'in_person' and _location is null and (select count(*) from public.locations l where l.kind = 'clinic') > 1 then
    raise exception 'Choose where you would like to be seen.' using errcode = '22023';
  end if;
  if cardinality(kind.subtypes) > 0 and (_subtype is null or not (_subtype = any (kind.subtypes))) then
    raise exception 'Choose what the follow-up is for.' using errcode = '22023';
  end if;
  if cardinality(kind.subtypes) = 0 and _subtype is not null then
    raise exception 'That appointment does not ask what it is for.' using errcode = '22023';
  end if;
  as_patient := private.can_act_for(_patient);
  if not as_patient and not private.in_scope(_patient) then
    raise exception 'You cannot book for this patient.' using errcode = '42501';
  end if;
  if as_patient and not private.in_scope(_patient) then
    if not kind.bookable_by_patients then
      raise exception 'Please contact the clinic to book this appointment.' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.care_team ct
      where ct.patient_id = _patient and ct.staff_id = _staff
        and ct.since <= private.london_today() and (ct.until is null or ct.until > private.london_today())
    ) then
      raise exception 'You can book with the clinicians who look after you.' using errcode = '42501';
    end if;
    -- A patient holds a few open bookings at most; the team books beyond that.
    if (select count(*) from public.appointments a where a.patient_id = _patient and a.status in ('booked', 'confirmed') and a.starts_at > now()) >= 3 then
      raise exception 'You already have three appointments booked. Please contact the clinic to book more.' using errcode = '22023';
    end if;
  end if;
  if not exists (select 1 from public.staff_profiles s where s.id = _staff and s.active and s.archived_at is null and s.clinical_role in ('doctor', 'nurse', 'health_coach')) then
    raise exception 'That clinician cannot be booked.' using errcode = '22023';
  end if;
  if _starts_at <= now() + interval '1 hour' or _starts_at > now() + interval '120 days' then
    raise exception 'Choose a time between an hour and four months from now.' using errcode = '22023';
  end if;
  local_end := local_start + make_interval(mins => kind.duration_min);
  if local_end::date <> local_start::date or not exists (
    select 1 from public.clinician_availability h
    where h.staff_id = _staff and h.active
      and h.weekday = extract(isodow from local_start)
      and h.start_time <= local_start::time and h.end_time >= local_end::time
      and (_location is null or h.location_id is null or h.location_id = _location)
  ) then
    raise exception 'That time is outside the clinician''s hours.' using errcode = '22023';
  end if;
  -- The place must suit the format: video and telephone use the virtual place or none, in person a clinic.
  if _location is not null and not exists (
    select 1 from public.locations l where l.id = _location and l.kind = (case fmt when 'in_person' then 'clinic' else 'video' end)::public.location_kind
  ) then
    raise exception 'That location does not suit this appointment.' using errcode = '22023';
  end if;
  -- One booking at a time per clinician: lock their row, then check for an overlap.
  perform 1 from public.staff_profiles where id = _staff for no key update;
  if exists (
    select 1 from public.appointments a
    where a.clinician_id = _staff and a.status in ('booked', 'confirmed')
      and a.starts_at < _starts_at + make_interval(mins => kind.duration_min)
      and a.starts_at + make_interval(mins => a.duration_min) > _starts_at
  ) then
    raise exception 'That time has just been taken. Please choose another.' using errcode = '23505';
  end if;
  insert into public.appointments (patient_id, clinician_id, location_id, starts_at, duration_min, type, status, source, appointment_type_id, booked_by, format, subtype)
  values (_patient, _staff, _location, _starts_at, kind.duration_min, kind.name, 'booked', 'clinic_hub', _type, me, fmt, _subtype)
  returning id into appt;
  return appt;
end;
$function$;

CREATE FUNCTION private.book_online(_type uuid, _staff uuid, _starts_at timestamp with time zone, _location uuid, _first_name text, _last_name text, _date_of_birth date, _email text, _phone text, _format public.appointment_format DEFAULT NULL::public.appointment_format, _subtype text DEFAULT NULL::text)
 RETURNS TABLE(appointment_id uuid, patient_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  kind public.appointment_types;
  local_start timestamp := _starts_at at time zone 'Europe/London';
  local_end timestamp;
  address text := lower(btrim(_email));
  new_patient uuid;
  existing boolean := false;
  possible integer := 0;
  matches integer;
  appt uuid;
  fmt public.appointment_format;
begin
  perform set_config('app.system_actor', 'online-booking', true);
  select * into kind from public.appointment_types t where t.id = _type and t.active and t.bookable_online;
  if not found then
    raise exception 'That appointment cannot be booked online.' using errcode = '22023';
  end if;
  fmt := coalesce(_format, kind.formats[1]);
  if fmt is null or not (fmt = any (kind.formats)) then
    raise exception 'That appointment is not offered in that way.' using errcode = '22023';
  end if;
  if fmt = 'in_person' and _location is null and (select count(*) from public.locations l where l.kind = 'clinic') > 1 then
    raise exception 'Choose where you would like to be seen.' using errcode = '22023';
  end if;
  if cardinality(kind.subtypes) > 0 and (_subtype is null or not (_subtype = any (kind.subtypes))) then
    raise exception 'Choose what the appointment is for.' using errcode = '22023';
  end if;
  if cardinality(kind.subtypes) = 0 and _subtype is not null then
    raise exception 'That appointment does not ask what it is for.' using errcode = '22023';
  end if;
  if nullif(btrim(_first_name), '') is null or nullif(btrim(_last_name), '') is null
    or char_length(btrim(_first_name)) > 80 or char_length(btrim(_last_name)) > 80 then
    raise exception 'Enter your first and last name.' using errcode = '22023';
  end if;
  if _date_of_birth is null or _date_of_birth > current_date or _date_of_birth < date '1900-01-01' then
    raise exception 'Enter your date of birth.' using errcode = '22023';
  end if;
  if _date_of_birth > (private.london_today() - interval '18 years')::date then
    raise exception 'Online booking is for adults. Please call the clinic to book for a child.' using errcode = '22023';
  end if;
  if address !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(address) > 254 then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if _phone is null or btrim(_phone) !~ '^\+?[0-9 ()-]{7,20}$' then
    raise exception 'Enter a phone number.' using errcode = '22023';
  end if;
  -- One person, one record: someone already on the clinic's books (by their email, as contact or
  -- sign-in address, and date of birth) is booked on their own record. With more than one such
  -- record (twins sharing an email) the first name decides; if it still cannot, the clinic books.
  -- An email shared with a different date of birth is someone else, such as a family member, who
  -- gets their own record. Nothing typed changes an existing record.
  select count(*) into matches
  from public.patient_profiles p left join public.profiles u on u.id = p.user_id
  where p.archived_at is null and p.date_of_birth = _date_of_birth
    and (lower(p.contact_email) = address or lower(u.email) = address);
  if matches = 1 then
    select p.id into new_patient
    from public.patient_profiles p left join public.profiles u on u.id = p.user_id
    where p.archived_at is null and p.date_of_birth = _date_of_birth
      and (lower(p.contact_email) = address or lower(u.email) = address);
  elsif matches > 1 then
    select count(*) into matches
    from public.patient_profiles p left join public.profiles u on u.id = p.user_id
    where p.archived_at is null and p.date_of_birth = _date_of_birth
      and (lower(p.contact_email) = address or lower(u.email) = address)
      and lower(btrim(p.first_name)) = lower(btrim(_first_name));
    if matches <> 1 then
      raise exception 'We cannot take this booking online. Please contact the clinic.' using errcode = '22023';
    end if;
    select p.id into new_patient
    from public.patient_profiles p left join public.profiles u on u.id = p.user_id
    where p.archived_at is null and p.date_of_birth = _date_of_birth
      and (lower(p.contact_email) = address or lower(u.email) = address)
      and lower(btrim(p.first_name)) = lower(btrim(_first_name));
  end if;
  existing := new_patient is not null;
  -- A suspended account is not booked online (one message for every refusal).
  if existing and exists (
    select 1 from public.patient_profiles p join public.profiles u on u.id = p.user_id
    where p.id = new_patient and u.status <> 'active'
  ) then
    raise exception 'We cannot take this booking online. Please contact the clinic.' using errcode = '22023';
  end if;

  -- Limits against misuse, with one message that says nothing about who has booked: two open online
  -- bookings per person (their record, email or phone), and at most 20 online bookings in any hour for the clinic.
  if (
    select count(*) from public.appointments a join public.patient_profiles p on p.id = a.patient_id
    where a.booked_online and a.status in ('booked', 'confirmed') and a.starts_at > now()
      and (a.patient_id = new_patient or lower(p.contact_email) = address
           or regexp_replace(p.contact_phone, '[^0-9]', '', 'g') = regexp_replace(_phone, '[^0-9]', '', 'g'))
  ) >= 2 or (
    select count(*) from public.appointments a where a.booked_online and a.created_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception 'We cannot take this booking online. Please contact the clinic.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.staff_profiles s join public.profiles u on u.id = s.user_id
    where s.id = _staff and s.active and s.archived_at is null and u.status = 'active' and s.clinical_role in ('doctor', 'nurse', 'health_coach')
  ) then
    raise exception 'That clinician cannot be booked.' using errcode = '22023';
  end if;
  -- The booking page offers three weeks; the database allows a few days more and nothing beyond.
  if _starts_at <= now() + interval '24 hours' or _starts_at > now() + interval '25 days' then
    raise exception 'Choose a time at least a day ahead, within the next three weeks.' using errcode = '22023';
  end if;
  if _location is not null and not exists (select 1 from public.locations l where l.id = _location and l.kind = (case fmt when 'in_person' then 'clinic' else 'video' end)::public.location_kind) then
    raise exception 'That location does not suit this appointment.' using errcode = '22023';
  end if;
  local_end := local_start + make_interval(mins => kind.duration_min);
  if local_end::date <> local_start::date or not exists (
    select 1 from public.clinician_availability h
    where h.staff_id = _staff and h.active
      and h.weekday = extract(isodow from local_start)
      and h.start_time <= local_start::time and h.end_time >= local_end::time
      and (_location is null or h.location_id is null or h.location_id = _location)
  ) then
    raise exception 'That time is not available. Please choose another.' using errcode = '22023';
  end if;
  perform 1 from public.staff_profiles where id = _staff for no key update;
  if exists (
    select 1 from public.appointments a
    where a.clinician_id = _staff and a.status in ('booked', 'confirmed')
      and a.starts_at < _starts_at + make_interval(mins => kind.duration_min)
      and a.starts_at + make_interval(mins => a.duration_min) > _starts_at
  ) then
    raise exception 'That time has just been taken. Please choose another.' using errcode = '23505';
  end if;

  if not existing then
    insert into public.patient_profiles (clinic_ref, first_name, last_name, date_of_birth, contact_email, contact_phone, booked_online_at)
    values ('SC-' || lpad(nextval('private.patient_ref_seq')::text, 6, '0'), btrim(_first_name), btrim(_last_name), _date_of_birth, address, btrim(_phone), now())
    returning id into new_patient;
  end if;

  insert into public.appointments (patient_id, clinician_id, location_id, starts_at, duration_min, type, status, source, appointment_type_id, booked_online, format, subtype)
  values (new_patient, _staff, _location, _starts_at, kind.duration_min, kind.name, 'booked', 'clinic_hub', _type, true, fmt, _subtype)
  returning id into appt;

  -- The clinician booked joins the care team of a record this booking made, so they can prepare. An
  -- existing record's care team is never changed by an anonymous booking (S-168): the team decides.
  if not existing then
    insert into public.care_team (patient_id, staff_id, relationship, since)
    select new_patient, s.id, (case s.clinical_role when 'doctor' then 'doctor' when 'nurse' then 'nurse' else 'health_coach' end)::public.care_relationship, private.london_today()
    from public.staff_profiles s
    where s.id = _staff;
  end if;

  -- A new record may be someone already on the clinic's books whose details were typed a little
  -- differently. Nothing is merged: the team is told, so a person decides.
  if not existing then
    select count(*) into possible from private.find_possible_duplicates(new_patient);
  end if;

  -- Admins and PAs are told, with a link and no name.
  insert into public.notifications (user_id, topic, title, body, link)
  select distinct r.user_id, 'appointments'::public.notification_topic, 'New online booking',
    case
      when existing and not exists (
        select 1 from public.care_team ct
        where ct.patient_id = new_patient and ct.staff_id = _staff
          and ct.since <= private.london_today() and (ct.until is null or ct.until > private.london_today())
      ) then 'An existing patient has booked online with a clinician not on their care team. Check the booking, and add the clinician if right.'
      when existing then 'An existing patient has booked online, on their own record. Check the booking is expected.'
      when possible > 0 then 'A new patient has booked online, and may already be on the clinic''s books. Open the booking to check before you invite them to the portal.'
      else 'A new patient has booked online. Check their details and invite them to the portal.'
    end,
    '/clinic/diary/' || appt::text
  from public.user_roles r join public.profiles u on u.id = r.user_id
  where r.role in ('admin', 'pa') and u.status = 'active';

  perform set_config('app.system_actor', '', true);
  appointment_id := appt;
  patient_id := new_patient;
  return next;
end;
$function$;
-- A move keeps the way it is held: the new place must suit the booking's own format, or the type's place for older bookings.
CREATE OR REPLACE FUNCTION private.move_appointment(_appointment uuid, _staff uuid, _starts_at timestamp with time zone, _location uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.appointments;
  kind public.appointment_types;
  local_start timestamp := _starts_at at time zone 'Europe/London';
  local_end timestamp;
  chosen_location uuid;
begin
  select * into a from public.appointments x where x.id = _appointment for update;
  if not found or not private.in_scope(a.patient_id)
    or exists (select 1 from public.patient_profiles p where p.id = a.patient_id and p.archived_at is not null)
    or not (
    private.has_role('admin') or private.has_role('pa') or private.has_role('doctor')
    or private.has_role('nurse') or private.has_role('health_coach')
  ) then
    raise exception 'You cannot move this appointment.' using errcode = '42501';
  end if;
  if a.status not in ('booked', 'confirmed') then
    raise exception 'This appointment is not open.' using errcode = '22023';
  end if;
  if a.source <> 'clinic_hub' then
    raise exception 'This appointment was booked in another system. Move it there.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.staff_profiles s join public.profiles u on u.id = s.user_id
    where s.id = _staff and s.active and s.archived_at is null and u.status = 'active' and s.clinical_role in ('doctor', 'nurse', 'health_coach')
  ) then
    raise exception 'That clinician cannot be booked.' using errcode = '22023';
  end if;
  if _starts_at <= now() or _starts_at > now() + interval '366 days' then
    raise exception 'Choose a time in the coming year.' using errcode = '22023';
  end if;
  if a.appointment_type_id is not null then
    select * into kind from public.appointment_types t where t.id = a.appointment_type_id;
    if _location is not null and not exists (select 1 from public.locations l where l.id = _location and l.kind = coalesce((case a.format when 'in_person' then 'clinic' else 'video' end)::public.location_kind, kind.location_kind)) then
      raise exception 'That location does not suit this appointment.' using errcode = '22023';
    end if;
  end if;
  local_end := local_start + make_interval(mins => a.duration_min);
  -- The place comes from the new clinician's hours at that time, unless one is named.
  select coalesce(_location, h.location_id) into chosen_location
  from public.clinician_availability h
  where h.staff_id = _staff and h.active
    and h.weekday = extract(isodow from local_start)
    and h.start_time <= local_start::time and h.end_time >= local_end::time
    and (_location is null or h.location_id is null or h.location_id = _location)
  order by h.location_id nulls last
  limit 1;
  if local_end::date <> local_start::date or not found then
    raise exception 'That time is outside the clinician''s hours.' using errcode = '22023';
  end if;
  if chosen_location is not null and a.appointment_type_id is not null
    and not exists (select 1 from public.locations l where l.id = chosen_location and l.kind = coalesce((case a.format when 'in_person' then 'clinic' else 'video' end)::public.location_kind, kind.location_kind)) then
    raise exception 'That location does not suit this appointment.' using errcode = '22023';
  end if;
  perform 1 from public.staff_profiles where id = _staff for no key update;
  if exists (
    select 1 from public.appointments x
    where x.clinician_id = _staff and x.id <> _appointment and x.status in ('booked', 'confirmed')
      and x.starts_at < _starts_at + make_interval(mins => a.duration_min)
      and x.starts_at + make_interval(mins => x.duration_min) > _starts_at
  ) then
    raise exception 'That time is already taken. Please choose another.' using errcode = '23505';
  end if;
  -- A confirmed booking stays confirmed.
  update public.appointments
  set clinician_id = _staff, starts_at = _starts_at, location_id = chosen_location
  where id = _appointment;

  -- The clinician the booking moves to joins the care team, if not already on it, so they can prepare.
  -- Only when a PA or admin moves it, or the person moving it is already on the care team: otherwise
  -- moving a booking to yourself would be a way onto any patient's care team (27 November 2026).
  insert into public.care_team (patient_id, staff_id, relationship, since)
  select a.patient_id, st.id, (case st.clinical_role when 'doctor' then 'doctor' when 'nurse' then 'nurse' else 'health_coach' end)::public.care_relationship, private.london_today()
  from public.staff_profiles st
  where st.id = _staff
    and (private.has_role('admin') or private.has_role('pa') or private.on_care_team(a.patient_id))
    and not exists (
    select 1 from public.care_team ct
    where ct.patient_id = a.patient_id and ct.staff_id = _staff
      and ct.since <= private.london_today() and (ct.until is null or ct.until > private.london_today())
  );
end;
$function$;


revoke all on function private.book_appointment(uuid, uuid, uuid, timestamptz, uuid, public.appointment_format, text) from public, anon;
grant execute on function private.book_appointment(uuid, uuid, uuid, timestamptz, uuid, public.appointment_format, text) to authenticated;
revoke all on function private.book_online(uuid, uuid, timestamptz, uuid, text, text, date, text, text, public.appointment_format, text) from public, anon, authenticated;
grant execute on function private.book_online(uuid, uuid, timestamptz, uuid, text, text, date, text, text, public.appointment_format, text) to service_role;

create function public.book_appointment(_patient uuid, _staff uuid, _type uuid, _starts_at timestamptz, _location uuid default null, _format public.appointment_format default null, _subtype text default null)
returns uuid
language sql
set search_path = ''
as $$ select private.book_appointment(_patient, _staff, _type, _starts_at, _location, _format, _subtype); $$;
revoke all on function public.book_appointment(uuid, uuid, uuid, timestamptz, uuid, public.appointment_format, text) from public, anon;
grant execute on function public.book_appointment(uuid, uuid, uuid, timestamptz, uuid, public.appointment_format, text) to authenticated, service_role;

create function public.book_online(_type uuid, _staff uuid, _starts_at timestamptz, _location uuid, _first_name text, _last_name text, _date_of_birth date, _email text, _phone text, _format public.appointment_format default null, _subtype text default null)
returns table (appointment_id uuid, patient_id uuid)
language sql
set search_path = ''
as $$ select * from private.book_online(_type, _staff, _starts_at, _location, _first_name, _last_name, _date_of_birth, _email, _phone, _format, _subtype); $$;
revoke all on function public.book_online(uuid, uuid, timestamptz, uuid, text, text, date, text, text, public.appointment_format, text) from public, anon, authenticated;
grant execute on function public.book_online(uuid, uuid, timestamptz, uuid, text, text, date, text, text, public.appointment_format, text) to service_role;
