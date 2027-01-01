/**
 * The sections of a consultation note, from Dr Schoeman's prototype (11 December 2026): every
 * doctor asks the same things, in the same order, and the answers are kept section by section for
 * research. Keys are stored in clinical_notes.sections; change a label freely, never a key.
 */

/** only: shown for that sex at birth alone (F or M); every field is shown when the patient's sex is not recorded. wide: spans both columns. */
export type NoteField = { key: string; label: string; hint?: string; single?: boolean; only?: "F" | "M"; wide?: boolean };
/** custom: drawn by its own part of the form (the follow-up brief and admin tasks), not as text boxes. */
export type NoteGroup = { key: string; title: string; fields: NoteField[]; custom?: true; aside?: string };

export const NOTE_GROUPS: NoteGroup[] = [
  { key: "problem", title: "Problem", fields: [{ key: "main_problem", label: "Main problem or reason for visit", hint: "For example perimenopause, fatigue, weight gain", single: true }] },
  {
    key: "presenting",
    title: "Presenting complaint",
    aside: "ask about each",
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
      { key: "erectile_dysfunction", label: "Erectile dysfunction", hint: "Onset, morning erections, what has helped", only: "M" },
      { key: "prostatism", label: "Symptoms of prostatism", hint: "Weak flow, hesitancy, waking at night to pass urine", only: "M" },
      { key: "vaginal_dryness", label: "Vaginal dryness", hint: "Dryness, discomfort, pain with intercourse", only: "F" },
      { key: "gut", label: "Gut", hint: "Bowels, bloating, reflux, intolerances" },
      { key: "other_issues", label: "Any other issues", hint: "Anything else the patient wants to raise" },
    ],
  },
  {
    key: "background",
    title: "Background",
    fields: [
      { key: "past_medical_history", label: "Past medical history", hint: "Conditions, hospital admissions" },
      { key: "surgical_history", label: "Surgical history", hint: "Operations and procedures, with the year; complications, anaesthetic problems" },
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
      { key: "pelvic_ultrasound", label: "Pelvic ultrasound", hint: "When, result", only: "F" },
      { key: "mammogram", label: "Mammogram", hint: "When, result", only: "F" },
      { key: "prostate_psa", label: "Prostate examination or PSA", hint: "When, result", only: "M" },
      { key: "endoscopy", label: "Endoscopy or colonoscopy", hint: "When, result" },
      { key: "other_screenings", label: "Other screenings", hint: "DEXA, CT calcium score, cervical, bowel screening" },
    ],
  },
  {
    key: "examination",
    title: "Examination",
    fields: [
      { key: "blood_pressure", label: "Blood pressure", hint: "mmHg, for example 120/80", single: true },
      { key: "examination", label: "Examination", hint: "Observations, physical examination, measurements", wide: true },
    ],
  },
  { key: "assessment", title: "Assessment", fields: [{ key: "assessment", label: "Assessment", hint: "Working impression, differential, risk factors" }] },
  { key: "plan", title: "Plan", fields: [{ key: "plan", label: "Plan", hint: "Investigations, prescriptions, referrals, lifestyle advice, follow-up" }] },
  { key: "further", title: "Further notes", fields: [{ key: "further_notes", label: "Further notes", hint: "Anything else; a recorded call's transcript arrives here to work from" }] },
  {
    key: "brief",
    title: "Follow-up and bloods brief",
    custom: true,
    fields: [
      { key: "follow_up_in", label: "Follow up in" },
      { key: "bloods_required", label: "Bloods required" },
      { key: "fasting", label: "Fasting" },
      { key: "hormone_window", label: "Hormone timing" },
      { key: "markers", label: "Markers" },
      { key: "patient_instructions", label: "Instructions for the patient" },
    ],
  },
  { key: "tasks", title: "Admin tasks", custom: true, fields: [{ key: "admin_tasks", label: "Admin tasks" }] },
];

export const FOLLOW_UP_IN = ["2 weeks", "4 weeks", "6 weeks", "8 weeks", "3 months", "6 months", "12 months"] as const;
export const BLOODS_REQUIRED = ["Yes, before the follow-up", "Yes, straight away"] as const;
export const FASTING = ["Fasting, 10 to 12 hours", "Morning sample, before 10am", "Not needed"] as const;
export const HORMONE_WINDOW = ["Day 2 to 5 of the cycle", "Day 19 to 22 of the cycle", "Before the next dose (trough)", "4 to 6 hours after gel or cream", "Any time"] as const;
export const MARKERS = [
  "Oestradiol", "Progesterone", "Testosterone", "SHBG", "FSH", "LH", "Prolactin", "DHEA-S", "Cortisol",
  "TSH", "Free T4", "Free T3", "Thyroid antibodies", "Vitamin D", "Ferritin", "B12", "Folate", "HbA1c",
  "Insulin", "Lipids", "ApoB", "Lp(a)", "hs-CRP", "FBC", "Haematocrit", "Liver function", "Kidney function", "PSA",
] as const;

/** Who an admin task is for. Admin tasks go to GoHighLevel, so they carry no clinical detail. */
export const TASK_WHO = ["Reception", "PA", "Admin", "Nurse", "Doctor"] as const;
export type AdminTask = { task: string; who: (typeof TASK_WHO)[number]; due: string };

/** The admin tasks kept in a note's sections (as JSON), or none. */
export function readAdminTasks(value: string | undefined): AdminTask[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((t: unknown) => {
      if (!t || typeof t !== "object") return [];
      const o = t as Record<string, unknown>;
      if (typeof o.task !== "string" || typeof o.due !== "string" || !(TASK_WHO as readonly unknown[]).includes(o.who)) return [];
      return [{ task: o.task, who: o.who as AdminTask["who"], due: o.due }];
    });
  } catch {
    return [];
  }
}

/** The fields to show for a patient: the ones for their sex at birth, and the shared ones. Everything shows when their sex is not recorded. */
export function fieldsFor(group: NoteGroup, sex: string | null | undefined): NoteField[] {
  const s = sex?.toUpperCase();
  return group.fields.filter((f) => !f.only || (s !== "F" && s !== "M") || f.only === s);
}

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
    const heading = group.title;
    // A note that is only further notes (a transcript, an old note) needs no heading.
    if (group.key === "further" && parts.length === 0) parts.push(sections[filled[0]!.key]!);
    else if (group.key === "tasks") {
      const tasks = readAdminTasks(sections.admin_tasks);
      if (tasks.length) parts.push(`${heading}\n${tasks.map((t) => `${t.task} (${t.who}, by ${t.due})`).join("\n")}`);
    } else if (group.fields.length === 1) parts.push(`${heading}\n${sections[filled[0]!.key]}`);
    else parts.push(`${heading}\n${filled.map((f) => `${f.label}: ${sections[f.key]}`).join("\n")}`);
  }
  return parts.join("\n\n");
}
