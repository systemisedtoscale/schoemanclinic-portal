/**
 * The parts of a general consultation letter, in the order Dr Schoeman writes them (her examples of
 * 2 December 2026). Each is plain text under its own key in `letters.content`; an empty part is left
 * out of the letter.
 */
export const SECTIONS = [
  { key: "summary", heading: null, label: "Opening", rows: "min-h-28" },
  { key: "concerns", heading: "Presenting concerns", label: "Presenting concerns", rows: "min-h-24" },
  { key: "blood_results", heading: "Blood results", label: "Blood results", rows: "min-h-40" },
  { key: "explanations", heading: "What your results mean", label: "What the results mean", rows: "min-h-40" },
  { key: "test_results", heading: "Test results", label: "Other test results", rows: "min-h-24" },
  { key: "treatment_plan", heading: "Treatment plan", label: "Treatment plan", rows: "min-h-40" },
  { key: "supplements", heading: "Supplements", label: "Supplements", rows: "min-h-28" },
  { key: "repeat_prescriptions", heading: "Repeat prescriptions", label: "Repeat prescriptions, by pharmacy", rows: "min-h-28" },
  { key: "lifestyle", heading: "Lifestyle recommendations", label: "Lifestyle recommendations", rows: "min-h-28" },
  { key: "next_steps", heading: "Next steps", label: "Next steps", rows: "min-h-24" },
  { key: "follow_up", heading: "Follow-up", label: "Follow-up", rows: "min-h-20" },
] as const;

/**
 * The parts of a referral letter to a consultant. Results stay under the same keys as in a consultation
 * letter, so the rule about unreleased results covers both. Supplement links are never part of it.
 */
export const REFERRAL_SECTIONS = [
  { key: "summary", heading: "Reason for referral", label: "Reason for referral", rows: "min-h-28" },
  { key: "concerns", heading: "Presenting concerns", label: "Presenting concerns and their history", rows: "min-h-40" },
  { key: "medical_history", heading: "Past medical history", label: "Past medical, surgical and family history", rows: "min-h-28" },
  { key: "medications", heading: "Current medicines and supplements", label: "Current medicines and supplements", rows: "min-h-28" },
  { key: "allergies", heading: "Allergies", label: "Allergies", rows: "min-h-20" },
  { key: "examination", heading: "Examination", label: "Examination", rows: "min-h-24" },
  { key: "blood_results", heading: "Blood results", label: "Blood results", rows: "min-h-40" },
  { key: "test_results", heading: "Other investigations", label: "Other investigations", rows: "min-h-24" },
  { key: "treatment_plan", heading: "Treatment so far", label: "Treatment so far", rows: "min-h-28" },
  { key: "request", heading: "What we are asking for", label: "What you are asking the consultant to do", rows: "min-h-24" },
] as const;

/** To the patient, or to a consultant about the patient. */
export const LETTER_KINDS = ["consultation", "referral"] as const;
export type LetterKind = (typeof LETTER_KINDS)[number];
export const LETTER_KIND_LABELS: Record<LetterKind, string> = { consultation: "Consultation letter to the patient", referral: "Referral letter to a consultant" };
export const readLetterKind = (value: unknown): LetterKind => (value === "referral" ? "referral" : "consultation");

export type SectionKey = (typeof SECTIONS)[number]["key"] | (typeof REFERRAL_SECTIONS)[number]["key"];
export type Section = { key: SectionKey; heading: string | null; label: string; rows: string };
export function sectionsFor(kind: LetterKind): readonly Section[] {
  return kind === "referral" ? REFERRAL_SECTIONS : SECTIONS;
}

export type LetterContent = Record<SectionKey | "greeting" | "qualifications", string>;

export const CONTENT_KEYS: readonly (keyof LetterContent)[] = ["greeting", ...new Set([...SECTIONS, ...REFERRAL_SECTIONS].map((s) => s.key)), "qualifications"];
export const SECTION_MAX = 20000;

/** What is stored may be anything shaped like an object: only text under a known key is read. */
export function readContent(value: unknown): LetterContent {
  const source = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(CONTENT_KEYS.map((key) => [key, typeof source[key] === "string" ? source[key] : ""])) as LetterContent;
}

/** Whether the letter tells the patient anything about test results. The database applies the same rule. */
export function writesAboutResults(content: LetterContent): boolean {
  return `${content.blood_results}${content.explanations}${content.test_results}`.trim() !== "";
}

/** The opening a new letter starts with, until the doctor writes their own. */
export const DEFAULT_OPENING = "Thank you for your recent consultation. This letter summarises what we discussed and the plan we agreed.";

/** The greeting a referral starts with, until the doctor chooses the consultant or writes their own. */
export const REFERRAL_GREETING = "Dear colleague,";

/** Under the consultant's name: speciality, hospital or clinic, address. The database writes the same lines at signing. */
export function consultantLines(c: { name: string; speciality: string | null; organisation: string | null; address: string | null }): string {
  return [c.speciality, c.organisation?.trim() === c.name.trim() ? null : c.organisation, c.address]
    .map((line) => line?.trim())
    .filter(Boolean)
    .join("\n");
}
