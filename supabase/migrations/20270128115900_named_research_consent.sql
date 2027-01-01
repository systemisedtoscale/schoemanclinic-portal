-- A second research consent, for research that keeps the patient's name (Dr Schoeman, 31 December 2026).
-- In its own migration: a new enum value cannot be used in the transaction that adds it.

alter type public.consent_type add value if not exists 'research_named';
