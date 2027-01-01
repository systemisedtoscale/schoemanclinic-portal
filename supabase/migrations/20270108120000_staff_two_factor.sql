-- Two-factor sign-in for staff (clinic decision, 31 December 2026; docs/SECURITY.md, S-11).
-- Once a team member has an authenticator app on their account, their password alone opens nothing:
-- every staff permission needs a session that has also passed the code (aal2). When the clinic makes it
-- compulsory, someone with no app holds no staff permission either, until they set one up.
-- Patients and guardians are unaffected.

-- One row, changed by hand in the SQL editor once the team is ready:
--   update private.staff_security set two_factor_required = true;
create table private.staff_security (
  only_row boolean primary key default true check (only_row),
  two_factor_required boolean not null default false
);
comment on table private.staff_security is 'Sign-in rules for the team. One row, never exposed through the Data API.';
insert into private.staff_security default values;
revoke all on private.staff_security from public, anon, authenticated, service_role;

create function private.staff_two_factor_required()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.two_factor_required from private.staff_security s), false);
$$;
comment on function private.staff_two_factor_required() is 'Must every team member use an authenticator app?';

create function public.staff_two_factor_required()
returns boolean
language sql stable security invoker set search_path = ''
as $$ select private.staff_two_factor_required(); $$;

create function private.session_passed_two_factor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
    or (
      not private.staff_two_factor_required()
      and not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = (select auth.uid()) and f.status = 'verified'
      )
    );
$$;
comment on function private.session_passed_two_factor() is 'True when the signed-in person has passed their authenticator code in this session, or has no app and the clinic does not require one.';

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

-- An admin resets a colleague's lost app. This checks and records it; the server then removes the app at
-- the sign-in service. Never your own: another admin does that, so a stolen session cannot remove the code.
create function private.record_two_factor_reset(_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
begin
  if actor is null or not (select private.has_role('admin')) then
    raise exception 'Only an admin can reset two-factor sign-in.' using errcode = '42501';
  end if;
  -- A password alone never removes a colleague's second step, whether or not the clinic requires one yet.
  if coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
    raise exception 'Set up two-factor sign-in on your own account first, then sign in with your code.' using errcode = '42501';
  end if;
  if _user = actor then
    raise exception 'Ask another admin to reset yours.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.staff_profiles s where s.user_id = _user) then
    raise exception 'That person is not on the team.' using errcode = '22023';
  end if;
  insert into public.audit_log (actor_id, actor_role, action, entity, entity_id)
  values (actor, 'admin', 'reset', 'two_factor', _user);
end;
$$;
comment on function private.record_two_factor_reset(uuid) is 'Admins only, never for themselves: checks and logs the reset of a team member''s authenticator app.';

create function public.record_two_factor_reset(_user uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.record_two_factor_reset(_user); $$;

revoke all on function private.staff_two_factor_required(), public.staff_two_factor_required(), private.session_passed_two_factor(),
  private.record_two_factor_reset(uuid), public.record_two_factor_reset(uuid) from public, anon, authenticated;
grant execute on function private.staff_two_factor_required(), public.staff_two_factor_required(), private.session_passed_two_factor(),
  private.record_two_factor_reset(uuid), public.record_two_factor_reset(uuid) to authenticated;
