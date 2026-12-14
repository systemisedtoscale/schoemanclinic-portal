-- Two repairs found when the newest migrations were first run against a local database (14 December 2026).
--
-- 1. Push subscriptions. The insert policy counted a person's devices with a query on the same table,
--    which Postgres refuses ("infinite recursion detected in policy"), so nobody could add a device.
--    The count moves into a small security definer function the policy calls; it answers only for the
--    signed-in person's own devices, and only the policy's role can run it.
-- 2. The four across-patient lookups (panel_latest_marker, panel_on_medicine, panel_with_diagnosis,
--    research_outcomes) write to the audit log (private.log_panel_lookup) but were declared STABLE. They
--    are VOLATILE, as are their invoker wrappers. The database lint flagged each one.

create function private.own_push_device_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.push_subscriptions s where s.user_id = (select auth.uid());
$$;
comment on function private.own_push_device_count() is 'How many push devices the signed-in person has. For the insert policy on push_subscriptions, which cannot count its own table.';
revoke all on function private.own_push_device_count() from public, anon, authenticated, service_role;
grant execute on function private.own_push_device_count() to authenticated;

drop policy "Active staff add a device of their own" on public.push_subscriptions;
create policy "Active staff add a device of their own" on public.push_subscriptions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and ((select private.is_clinical_staff()) or (select private.has_role('admin')))
    -- Ten devices a person at most.
    and (select private.own_push_device_count()) < 10
  );

alter function private.panel_latest_marker(text, numeric, numeric) volatile;
alter function public.panel_latest_marker(text, numeric, numeric) volatile;
alter function private.panel_on_medicine(text) volatile;
alter function public.panel_on_medicine(text) volatile;
alter function private.panel_with_diagnosis(text) volatile;
alter function public.panel_with_diagnosis(text) volatile;
alter function private.research_outcomes(text, text) volatile;
alter function public.research_outcomes(text, text) volatile;
