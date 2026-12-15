/** The kinds of professional contact, each with the GoHighLevel tag that marks it there. */
export const CONTACT_KINDS = ["pharmacy", "specialist", "doctor", "gp", "lab", "other"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

export const CONTACT_KIND_LABELS: Record<ContactKind, string> = {
  pharmacy: "Pharmacy",
  specialist: "Specialist",
  doctor: "Doctor",
  gp: "GP practice",
  lab: "Lab",
  other: "Other",
};

/**
 * The GoHighLevel tag for each kind. A contact tagged with one of these in GoHighLevel is copied into
 * Clinic Hub each night; one added here gets its tag there. "other" has no tag: added here only.
 */
export const CONTACT_TAGS: Partial<Record<ContactKind, string>> = {
  pharmacy: "pharmacy",
  specialist: "specialist",
  doctor: "doctor",
  gp: "gp",
  lab: "lab",
};
