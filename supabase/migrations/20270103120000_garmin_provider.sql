-- Garmin joins Oura and WHOOP as a wearable a patient can link (clinic decision, 18 December 2026).
-- A value added to an enum can be used only once this transaction has committed, so the tables and
-- functions that use it follow in the next migration.

alter type public.wearable_provider add value if not exists 'garmin';
