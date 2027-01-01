/**
 * The specialities a referral may be for, with the words that name each: the department, or the person in it.
 * Used to notice a referral mentioned in a recorded call, and to find the matching people in Contacts, whose
 * speciality is typed freely. The keys are also a check on public.referral_prompts: change both together.
 */
export const SPECIALITIES = {
  allergy: { label: "allergy", words: /\b(?:allergists?|immunolog(?:y|ists?)|allergy (?:clinic|specialist|consultant|team))\b/i },
  breast: { label: "breast surgery", words: /\bbreast (?:surg(?:ery|eons?)|clinic|specialist|consultant|team|unit)\b/i },
  cardiology: { label: "cardiology", words: /\b(?:cardiolog(?:y|ists?)|(?:heart|cardiac) (?:specialist|consultant|clinic|team))\b/i },
  dermatology: { label: "dermatology", words: /\b(?:dermatolog(?:y|ists?)|skin (?:specialist|clinic))\b/i },
  dietetics: { label: "dietetics", words: /\b(?:dietetics?|dieti[ct]ians?)\b/i },
  endocrinology: { label: "endocrinology", words: /\bendocrinolog(?:y|ists?)\b/i },
  ent: { label: "ENT", words: /\b(?:[Ee]ar,? nose,? and throat|ENT|[Oo]tolaryngolog(?:y|ists?))\b/ },
  fertility: { label: "fertility", words: /\bfertility (?:clinic|specialist|consultant|team|unit)\b/i },
  gastroenterology: { label: "gastroenterology", words: /\bgastro(?:enterolog(?:y|ists?))?\b/i },
  genetics: { label: "genetics", words: /\b(?:clinical genetics|genetics (?:clinic|team|service)|geneticists?|genetic counsell(?:ing|ors?))\b/i },
  gynaecology: { label: "gynaecology", words: /\b(?:uro-?)?gyna?ecolog(?:y|ists?)\b/i },
  haematology: { label: "haematology", words: /\bha?ematolog(?:y|ists?)\b/i },
  nephrology: { label: "nephrology", words: /\b(?:nephrolog(?:y|ists?)|(?:renal|kidney) (?:physician|specialist|consultant|clinic|team))\b/i },
  neurology: { label: "neurology", words: /\bneurolog(?:y|ists?)\b/i },
  oncology: { label: "oncology", words: /\boncolog(?:y|ists?)\b/i },
  ophthalmology: { label: "ophthalmology", words: /\b(?:ophthalmolog(?:y|ists?)|eye (?:specialist|surgeon|consultant|clinic))\b/i },
  orthopaedics: { label: "orthopaedics", words: /\borthopa?edics?\b/i },
  pain: { label: "a pain clinic", words: /\bpain (?:clinic|specialist|consultant|management)\b/i },
  physiotherapy: { label: "physiotherapy", words: /\b(?:physiotherap(?:y|ists?)|physio)\b/i },
  psychiatry: { label: "psychiatry", words: /\bpsychiatr(?:y|ists?)\b/i },
  psychology: { label: "psychology", words: /\bpsycholog(?:y|ists?)\b/i },
  respiratory: { label: "respiratory medicine", words: /\b(?:respiratory (?:medicine|physician|specialist|consultant|clinic|team)|pulmonolog(?:y|ists?)|(?:chest|lung) (?:physician|specialist|consultant|clinic))\b/i },
  rheumatology: { label: "rheumatology", words: /\brheumatolog(?:y|ists?)\b/i },
  sleep: { label: "a sleep clinic", words: /\bsleep (?:clinic|specialist|consultant|medicine)\b/i },
  urology: { label: "urology", words: /\burolog(?:y|ists?)\b/i },
  vascular: { label: "vascular surgery", words: /\bvascular (?:surg(?:ery|eons?)|specialist|consultant|clinic|team)\b/i },
} as const satisfies Record<string, { label: string; words: RegExp }>;

export type Speciality = keyof typeof SPECIALITIES;
export const SPECIALITY_KEYS = Object.keys(SPECIALITIES) as Speciality[];

export const readSpeciality = (value: unknown): Speciality | null => SPECIALITY_KEYS.find((key) => key === value) ?? null;

/** Whether a contact's speciality, as typed in Contacts, is this one. */
export function practises(contactSpeciality: string | null, speciality: Speciality): boolean {
  if (!contactSpeciality) return false;
  const { label, words } = SPECIALITIES[speciality];
  return words.test(contactSpeciality) || contactSpeciality.trim().toLowerCase() === label.toLowerCase() || contactSpeciality.trim().toLowerCase() === speciality;
}
