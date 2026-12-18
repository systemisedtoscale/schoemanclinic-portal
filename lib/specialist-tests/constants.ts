/** Specialist tests under Labs (Dr Schoeman, 16 and 17 December 2026). */

export const TEST_PROVIDERS = ["gutmap", "regenerus", "nordic", "other"] as const;
export type TestProvider = (typeof TEST_PROVIDERS)[number];
export const TEST_PROVIDER_LABELS: Record<TestProvider, string> = {
  gutmap: "GutMap",
  regenerus: "Regenerus",
  nordic: "Nordic Laboratories",
  other: "Another provider",
};

export const TEST_CATEGORIES = ["gut", "dna", "microbiome", "hormones", "mycotoxins", "environmental", "other"] as const;
export type TestCategory = (typeof TEST_CATEGORIES)[number];
export const TEST_CATEGORY_LABELS: Record<TestCategory, string> = {
  gut: "Gut health",
  dna: "DNA and genetics",
  microbiome: "Microbiome (oral, vaginal and other)",
  hormones: "Hormones (for example DUTCH)",
  mycotoxins: "Mycotoxins",
  environmental: "Environmental toxins",
  other: "Other",
};

export const TEST_STATUSES = ["ordered", "kit_sent", "sample_sent", "results_in", "reviewed", "cancelled"] as const;
export type TestStatus = (typeof TEST_STATUSES)[number];
export const TEST_STATUS_LABELS: Record<TestStatus, string> = {
  ordered: "Ordered",
  kit_sent: "Kit sent to patient",
  sample_sent: "Sample at the lab",
  results_in: "Results in",
  reviewed: "Reviewed",
  cancelled: "Cancelled",
};

/** Still waiting for results. */
export const AWAITING_STATUSES: readonly TestStatus[] = ["ordered", "kit_sent", "sample_sent"];
/** Shown on the Specialist tests page: everything not yet reviewed or cancelled. */
export const OPEN_STATUSES: readonly TestStatus[] = ["ordered", "kit_sent", "sample_sent", "results_in"];

/** Common tests, offered as suggestions; any name can be typed. */
export const TEST_SUGGESTIONS = [
  "GutMap gut microbiome",
  "GutMap food sensitivities",
  "GutMap gut DNA",
  "GutMap methylation",
  "DUTCH Complete",
  "DUTCH Plus",
  "Oral microbiome",
  "Vaginal microbiome",
  "Mycotoxin panel",
  "Environmental toxins panel",
  "Organic acids (OAT)",
] as const;
