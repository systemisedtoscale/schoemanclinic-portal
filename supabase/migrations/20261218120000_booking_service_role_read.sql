-- The server reads appointment types and clinicians' hours with the service role for the public
-- booking page and for appointment reminders. The live database had no read grant on these two
-- tables for that role, so /book failed with "permission denied" (42501) and reminders could not
-- read late fees. Reading only: every change to these tables goes through a signed-in admin's
-- session and its policies. Revoking first makes a local database match the live one, where the
-- service role had nothing, so the role can only read these tables everywhere.
revoke all on table public.appointment_types, public.clinician_availability from service_role;
grant select on table public.appointment_types, public.clinician_availability to service_role;
