import { questionsFor } from "@/lib/questionnaire/questions";
import type { NoteSections } from "@/lib/notes/structure";

/**
 * What the patient wrote in the medical history questionnaire, set into the boxes of a first note
 * (Dr Schoeman, 29 December 2026). Each note field lists the questions that feed it, by question id,
 * with a short label where several answers share a box. The doctor reads, corrects and signs: nothing
 * here is a finding, only what the patient said.
 */
const FEEDS: Record<string, readonly (readonly [id: string, label: string | null])[]> = {
  main_issues: [["mainConcerns", null], ["goals", "Goals"], ["trigger", "Trigger"], ["betterWorse", "Better or worse"], ["lastWell", "Last felt well"], ["otherConcerns", "Other concerns"]],
  current_supplements: [["supplements", null]],
  sleep: [["sleepHours", "Hours"], ["sleepProblems", "Problems"]],
  mood: [["stress", "Stress out of 10"], ["stressSources", "Sources of stress"]],
  weight: [["height", "Height"], ["weight", "Weight"], ["weightChange", "Changed in 12 months"], ["weightChangeDetail", "Detail"]],
  diet: [["typicalDay", null], ["water", "Water"], ["caffeine", "Caffeine"]],
  exercise: [["exercise", null]],
  gut: [["bowels", "Bowels"]],
  other_issues: [["symptoms", "Symptoms in the last 3 months"], ["symptomsOther", null]],
  past_medical_history: [
    ["diagnoses", "Diagnoses"], ["diagnosesDetail", "Detail"], ["otherDiagnoses", "Other"], ["admissions", "Hospital admissions"],
    ["injuries", "Injuries"], ["mentalHealth", "Mental health support"], ["antibiotics", "Antibiotic courses in 5 years"],
    ["pregnancies", "Pregnancies and births"], ["womensConditions", "Women's health"], ["mensConditions", "Men's health"],
  ],
  // "operations" was one question with admissions until January 2027.
  surgical_history: [["surgery", null], ["anaesthetic", "Anaesthetic problems"], ["operations", "Operations and admissions"]],
  previous_medications: [["alreadyTried", "Already tried"], ["medications", "Current medication"], ["contraceptionHrt", "Contraception or HRT"], ["testosteroneUse", "Testosterone or steroids"], ["testosteroneDetail", null]],
  allergies: [["drugAllergies", "Medicines"], ["foodAllergies", "Food"], ["otherAllergies", "Other"], ["anaphylaxis", "Anaphylaxis"], ["adrenalinePen", "Carries an adrenaline pen"]],
  family_history: [["familyConditions", null], ["familyDetail", "Detail"], ["parents", "Parents"], ["genetic", "Genetic conditions"]],
  social_history: [["smoking", "Smoking"], ["smokingDetail", null], ["alcohol", "Alcohol units a week"], ["drugs", "Recreational drugs"], ["shiftsTravel", "Night shifts or travel"], ["exposure", "Exposures"]],
  mammogram: [["mammogram", null]],
  prostate_psa: [["psa", null]],
  other_screenings: [["smear", "Cervical screening"]],
};

/** Questions since reworded: answers already sent are stored under the old words. */
const EARLIER_QUESTIONS: readonly (readonly [question: string, id: string])[] = [
  ["Medical history: Have you had any operations, procedures or hospital admissions?", "operations"],
];

/** Questionnaire answers keyed by question id, built from the stored "Section: question" lines. */
function byId(answers: { question: string; answer: string }[]): Map<string, string> {
  const lookup = new Map<string, string>(EARLIER_QUESTIONS);
  for (const sex of ["F", "M"] as const) {
    for (const section of questionsFor(sex)) for (const q of section.questions) lookup.set(`${section.title}: ${q.label}`, q.id);
  }
  const out = new Map<string, string>();
  for (const a of answers) {
    const id = lookup.get(a.question);
    if (id && a.answer.trim()) out.set(id, a.answer.trim());
  }
  return out;
}

/** The first note's boxes, filled from a questionnaire's answers. Empty when nothing maps. */
export function prefillFromQuestionnaire(answers: { question: string; answer: string }[]): NoteSections {
  const got = byId(answers);
  const sections: NoteSections = {};
  for (const [field, feeds] of Object.entries(FEEDS)) {
    const lines = feeds.flatMap(([id, label]) => {
      const value = got.get(id);
      return value ? [label ? `${label}: ${value}` : value] : [];
    });
    if (lines.length) sections[field] = lines.join("\n");
  }
  return sections;
}
