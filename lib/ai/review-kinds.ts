/** The kinds of point a record review makes, and their words on screen. */
export const REVIEW_KINDS = ["pattern", "link", "gap", "check"] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export const REVIEW_KIND_LABELS: Record<ReviewKind, string> = {
  pattern: "Pattern over time",
  link: "Possible link",
  gap: "Possible gap",
  check: "Worth checking",
};
