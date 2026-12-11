-- A short alert to patients who agreed to environmental data when the air or pollen around their
-- postcode area is bad today (Dr Schoeman, 11 December 2026: asthma, neuroinflammation). Only
-- patients with the environment consent and a portal account; the alert names the area, never them.

create function private.environment_alert_recipients(_outcode text)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id
  from public.patient_profiles p
  join public.profiles a on a.id = p.user_id and a.status = 'active'
  where p.archived_at is null
    and p.user_id is not null
    and p.postcode is not null
    and upper(split_part(btrim(p.postcode), ' ', 1)) = upper(_outcode)
    and private.has_environment_consent(p.id);
$$;
create function public.environment_alert_recipients(_outcode text)
returns table (user_id uuid) language sql stable security invoker set search_path = ''
as $$ select * from private.environment_alert_recipients(_outcode); $$;

revoke all on function private.environment_alert_recipients(text), public.environment_alert_recipients(text) from public, anon, authenticated;
grant execute on function private.environment_alert_recipients(text), public.environment_alert_recipients(text) to service_role;
