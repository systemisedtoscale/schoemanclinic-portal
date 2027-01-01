-- Two-factor sign-in for staff (clinic decision, 31 December 2026; docs/SECURITY.md, S-11).
-- Once a team member has an authenticator app on their account, their password alone opens nothing:
-- every staff permission needs a session that has also passed the code (aal2). Someone with no app
-- yet is unaffected here; Clinic Hub sends them to set one up (STAFF_TWO_FACTOR_REQUIRED).
-- Patients and guardians are unaffected.

create function private.session_passed_two_factor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    );
$$;
comment on function private.session_passed_two_factor() is 'True when the signed-in person has passed their authenticator code in this session, or has no authenticator app set up.';
revoke all on function private.session_passed_two_factor() from public, anon;
grant execute on function private.session_passed_two_factor() to authenticated;

-- Every staff role check goes through this function. The code is only asked of the signed-in person:
-- the service role checks other people by name and has no session of its own.
create or replace function private.is_active_staff(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_profiles s
    where s.user_id = _user_id and s.active and s.archived_at is null
  )
  and (_user_id is distinct from (select auth.uid()) or private.session_passed_two_factor());
$$;
comment on function private.is_active_staff(uuid) is 'Has this person an active, unarchived staff profile? A staff role counts only with one. For the signed-in person, a set-up authenticator app must also have been passed in this session.';

create or replace function private.my_staff_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.staff_profiles s
  join public.profiles p on p.id = s.user_id
  where s.user_id = (select auth.uid())
    and p.status <> 'suspended'
    and s.active
    and s.archived_at is null
    and private.session_passed_two_factor();
$$;
comment on function private.my_staff_id() is 'The signed-in person''s staff_profiles id, so a write cannot be attributed to someone else. None until a set-up authenticator app has been passed.';
