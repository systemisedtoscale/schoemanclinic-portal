/**
 * The sections of a consultation note, from Dr Schoeman's prototype (11 December 2026): every
 * doctor asks the same things, in the same order, and the answers are kept section by section for
 * research. Keys are stored in clinical_notes.sections; change a label freely, never a key.
 */

export type NoteField = { key: string; label: string; hint?: string; single?: boolean };
export type NoteGroup = { key: string; title: string; fields: NoteField[] };

export const NOTE_GROUPS: NoteGroup[] = [
  { key: "problem", title: "Problem", fields: [{ key: "main_problem", label: "Main problem or reason for visit", hint: "For example perimenopause, fatigue, weight gain", single: true }] },
  {
    key: "presenting",
    title: "Presenting complaint: ask about each",
    fields: [
      { key: "main_issues", label: "Main issues", hint: "What the patient wants help with, in their own words" },
      { key: "current_supplements", label: "Current supplements", hint: "Name, dose, frequency; brand if given" },
      { key: "sleep", label: "Sleep quality", hint: "Falls asleep easily? Wakes at night? Wakes refreshed?" },
      { key: "energy", label: "Energy levels", hint: "Through the day; crashes, timing" },
      { key: "cognition", label: "Brain fog and cognition", hint: "Concentration, word-finding, memory" },
      { key: "mood", label: "Mood", hint: "Anxiety, low mood, irritability, tearfulness" },
      { key: "weight", label: "Weight", hint: "Trajectory, distribution, cravings" },
      { key: "diet", label: "Diet", hint: "Typical day; alcohol, caffeine, water" },
      { key: "joints_muscles", label: "Joints and muscles", hint: "Pain, stiffness, strength" },
      { key: "exercise", label: "Exercise", hint: "Type, frequency, intensity" },
      { key: "skin", label: "Skin", hint: "Dryness, breakouts, pigmentation" },
      { key: "hair", label: "Hair", hint: "Thinning, shedding, texture" },
      { key: "libido", label: "Libido", hint: "Interest, satisfaction" },
      { key: "gut", label: "Gut", hint: "Bowels, bloating, reflux, intolerances" },
      { key: "other_issues", label: "Any other issues", hint: "Anything else the patient wants to raise" },
    ],
  },
  {
    key: "background",
    title: "Background",
    fields: [
      { key: "past_medical_history", label: "Past medical history", hint: "Conditions, surgery, hospital admissions" },
      { key: "previous_medications", label: "Previous medications", hint: "What helped, what did not, why stopped" },
      { key: "allergies", label: "Allergies", hint: "Drug, food, environmental; reaction" },
      { key: "family_history", label: "Family history", hint: "Parents, siblings; cancer, cardiac, autoimmune, dementia" },
      { key: "social_history", label: "Social history", hint: "Smoking, alcohol units a week, work, stress, relationships" },
    ],
  },
  {
    key: "screenings",
    title: "Previous screenings",
    fields: [
      { key: "imaging", label: "MRI and imaging", hint: "What, when, result" },
      { key: "pelvic_ultrasound", label: "Pelvic ultrasound", hint: "When, result" },
      { key: "mammogram", label: "Mammogram", hint: "When, result" },
      { key: "prostate_psa", label: "Prostate examination or PSA", hint: "When, result" },
      { key: "endoscopy", label: "Endoscopy or colonoscopy", hint: "When, result" },
      { key: "other_screenings", label: "Other screenings", hint: "DEXA, CT calcium score, cervical, bowel screening" },
    ],
  },
  { key: "examination", title: "Examination", fields: [{ key: "examination", label: "Examination", hint: "Observations, physical examination, measurements" }] },
  { key: "assessment", title: "Assessment", fields: [{ key: "assessment", label: "Assessment", hint: "Working impression, differential, risk factors" }] },
  { key: "plan", title: "Plan", fields: [{ key: "plan", label: "Plan", hint: "Investigations, prescriptions, referrals, lifestyle advice, follow-up" }] },
  { key: "further", title: "Further notes", fields: [{ key: "further_notes", label: "Further notes", hint: "Anything else; a recorded call's transcript arrives here to work from" }] },
];

export const NOTE_FIELD_KEYS = NOTE_GROUPS.flatMap((g) => g.fields.map((f) => f.key));
export type NoteSections = Record<string, string>;

const FIELD_MAX = 10_000;

/** The sections typed in a form (fields named "s_<key>"), empty ones left out. Null if one is too long. */
export function readSections(formData: FormData): NoteSections | null {
  const out: NoteSections = {};
  for (const key of NOTE_FIELD_KEYS) {
    const value = formData.get(`s_${key}`);
    if (typeof value !== "string") continue;
    const text = value.trim();
    if (text.length > FIELD_MAX) return null;
    if (text) out[key] = text;
  }
  return out;
}

/** The note written out from its sections, with headings: what is read, drafted into letters and signed. */
export function composeNote(sections: NoteSections): string {
  const parts: string[] = [];
  for (const group of NOTE_GROUPS) {
    const filled = group.fields.filter((f) => sections[f.key]);
    if (filled.length === 0) continue;
    const heading = group.title.replace(/: ask about each$/, "");
    // A note that is only further notes (a transcript, an old note) needs no heading.
    if (group.key === "further" && parts.length === 0) parts.push(sections[filled[0]!.key]!);
    else if (group.fields.length === 1) parts.push(`${heading}\n${sections[filled[0]!.key]}`);
    else parts.push(`${heading}\n${filled.map((f) => `${f.label}: ${sections[f.key]}`).join("\n")}`);
  }
  return parts.join("\n\n");
}
