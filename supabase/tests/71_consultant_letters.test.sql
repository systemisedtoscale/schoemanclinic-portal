-- Letters received from other consultants (Dr Schoeman's review of 29 December 2026).
-- Ids from supabase/seed.sql: Eleanor (patient) a..11 / d..01, Priya (PA) a..03, Gina (doctor) a..01.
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
create function t.n(_user uuid, _sql text) returns int language plpgsql as $$
declare result int;
begin
  perform t.become(_user);
  execute format('select count(*) from (%s) q', _sql) into result;
  reset role;
  return result;
end;
$$;

select ok('consultant_letter' = any (enum_range(null::public.doc_kind)::text[]), 'the document kind exists');

-- A PA files a letter received from a consultant.
select is(t.run('a0000000-0000-4000-8000-000000000003', $q$
  insert into public.documents (patient_id, kind, title, storage_path, source, uploaded_by)
  values ('d0000000-0000-4000-8000-000000000001', 'consultant_letter', 'Cardiology letter', 'd0000000-0000-4000-8000-000000000001/consultant-test.pdf', 'staff_upload', 'a0000000-0000-4000-8000-000000000003')$q$), 1, 'a PA files a letter from another consultant');

-- The patient does not see it until it is shared.
select is(t.n('a0000000-0000-4000-8000-000000000011', $q$select 1 from public.documents where kind = 'consultant_letter'$q$), 0, 'the patient does not see it before it is shared');
select is(t.run('a0000000-0000-4000-8000-000000000003', $q$update public.documents set shared_with_patient = true, shared_at = now() where kind = 'consultant_letter'$q$), 1, 'a PA shares it');
select is(t.n('a0000000-0000-4000-8000-000000000011', $q$select 1 from public.documents where kind = 'consultant_letter'$q$), 1, 'the patient sees it once it is shared');

-- Another patient never sees it.
select is(t.n('a0000000-0000-4000-8000-000000000012', $q$select 1 from public.documents where kind = 'consultant_letter'$q$), 0, 'another patient does not see it');

-- A patient cannot file one, and an archived one is hidden from them.
select throws_ok($$ select t.run('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.documents (patient_id, kind, title, storage_path, source, uploaded_by, shared_with_patient)
  values ('d0000000-0000-4000-8000-000000000001', 'consultant_letter', 'Mine', 'd0000000-0000-4000-8000-000000000001/mine.pdf', 'patient_upload', 'a0000000-0000-4000-8000-000000000011', true)$q$) $$,
  '42501', null, 'a patient cannot file a letter from a consultant');
select is(t.run('a0000000-0000-4000-8000-000000000003', $q$update public.documents set archived_at = now() where kind = 'consultant_letter'$q$), 1, 'a PA archives it');
select is(t.n('a0000000-0000-4000-8000-000000000011', $q$select 1 from public.documents where kind = 'consultant_letter'$q$), 0, 'an archived letter is hidden from the patient');

select * from finish();
rollback;
