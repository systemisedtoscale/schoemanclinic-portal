-- The medical history questionnaire is kept with the other submitted forms (Dr Schoeman, 16 December 2026).
-- Its own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.form_kind add value if not exists 'questionnaire';
