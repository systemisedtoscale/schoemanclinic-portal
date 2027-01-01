/** Words and limits for the admin lists, shared by the server and the screens. */

/** May open the lists. Only PAs and admins change them (row-level security says the same). */
export const LIST_READERS = ["doctor", "pa", "admin"] as const;
export const LIST_KEEPERS = ["pa", "admin"] as const;

export const WANTS = ["earlier", "later", "any"] as const;
export type Wants = (typeof WANTS)[number];
export const WANTS_LABEL: Record<Wants, string> = { earlier: "Earlier", later: "Later", any: "Any time" };

export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { high: "High", medium: "Medium", low: "Low" };

export const RESPONSES = ["accepted", "declined"] as const;
export type Response = (typeof RESPONSES)[number];
export const RESPONSE_LABEL: Record<Response, string> = { accepted: "Accepted", declined: "Declined" };

export const OUTCOMES = ["interested", "not_interested", "no_answer"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_LABEL: Record<Outcome, string> = { interested: "Interested", not_interested: "Not interested", no_answer: "No answer" };

export const COMMENT_MAX = 1000;
export const REASON_MAX = 300;
export const COMMENT_HINT = "Administrative only. Keep clinical detail in the notes.";

/** One of a fixed list of values, or null. */
export function oneOf<T extends string>(list: readonly T[], value: string | null): T | null {
  return list.find((item) => item === value) ?? null;
}
