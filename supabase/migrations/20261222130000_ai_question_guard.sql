-- A question typed to the AI must not name a patient (the clinic's rule, 11 December 2026): Clinic Hub
-- asks the database, before sending, whether the text contains the surname of any patient the person
-- can open. The answer is only yes or no.

create function private.text_names_patient(_text text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.patient_profiles p
    where p.archived_at is null
      and char_length(btrim(p.last_name)) >= 3
      and private.in_scope(p.id)
      and lower(_text) ~ ('\m' || regexp_replace(lower(btrim(p.last_name)), '([^[:alnum:][:space:]])', '\\\1', 'g') || '\M')
  );
$$;
create function public.text_names_patient(_text text)
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.text_names_patient(_text); $$;

revoke all on function private.text_names_patient(text), public.text_names_patient(text) from public, anon, authenticated;
grant execute on function private.text_names_patient(text), public.text_names_patient(text) to authenticated;
