/** What a library document is. Each kind sits in one section; the section is where people look for it. */
export const LIBRARY_KINDS = {
  protocol: "Treatment protocol",
  prescription: "Prescription guidance",
  research: "Evidence summary",
  training: "Training material",
  guide: "Guide or handout",
  example_letter: "Example letter",
  other: "Other",
} as const;
export type LibraryKind = keyof typeof LIBRARY_KINDS;

/** The clinic's four sections (Dr Schoeman, 1 January 2027). Every kind is in exactly one. */
export const LIBRARY_SECTIONS = {
  protocols: { label: "Treatment protocols", kinds: ["protocol"] },
  prescriptions: { label: "Prescriptions", kinds: ["prescription"] },
  evidence: { label: "Evidence", kinds: ["research"] },
  training: { label: "Training", kinds: ["training", "guide", "example_letter", "other"] },
} as const satisfies Record<string, { label: string; kinds: readonly LibraryKind[] }>;
export type LibrarySection = keyof typeof LIBRARY_SECTIONS;

export const SECTION_KEYS = Object.keys(LIBRARY_SECTIONS) as LibrarySection[];
export const KIND_KEYS = Object.keys(LIBRARY_KINDS) as LibraryKind[];

export function kindLabel(kind: string): string {
  return kind in LIBRARY_KINDS ? LIBRARY_KINDS[kind as LibraryKind] : kind;
}

export function sectionLabel(kind: string): string {
  const found = SECTION_KEYS.find((key) => (LIBRARY_SECTIONS[key].kinds as readonly string[]).includes(kind));
  return found ? LIBRARY_SECTIONS[found].label : "Library";
}

export const MAX_LIBRARY_CHARS = 500_000;
