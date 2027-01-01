/** When a check-in can be sent, in weeks from today. */
export const CHECK_IN_WEEKS = [1, 2, 3, 4, 6, 8, 12] as const;
export const CHECK_IN_MAX = 5000;
/** The email's subject is the same for everyone, so a treatment is never named in an inbox preview. */
export const CHECK_IN_SUBJECT = "How are you getting on?";
