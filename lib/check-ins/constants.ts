/** When a check-in can be sent, in weeks from today. */
export const CHECK_IN_WEEKS = [1, 2, 3, 4, 6, 8, 12] as const;
export const CHECK_IN_MAX = 5000;
/** The email's subject is the same for everyone, so a treatment is never named in an inbox preview. */
export const CHECK_IN_SUBJECT = "How are you getting on?";
export const CHECK_IN_PREVIEW = "A message from your clinician at The Schoeman Clinic.";
/** One not sent within this many days of its date is never sent, as private.claim_check_ins has it. */
export const CHECK_IN_LATEST_DAYS = 14;
