/**
 * Takes identifying details out of text before it leaves Clinic Hub for the AI service. The
 * patient's own details from their record (first name, surname, date of birth, clinic reference,
 * address, email, phone) are replaced wherever they appear, and any email address, UK phone number
 * or UK postcode is replaced whoever it belongs to. The clinic's rule (Dr Schoeman, 11 December 2026):
 * nothing that identifies the patient reaches the AI. Placeholders are in square brackets.
 */

export type RedactionDetails = {
  /** Taken out too; a letter greets the patient by it again once the draft is back in Clinic Hub. */
  firstName?: string | null;
  lastName: string;
  dateOfBirth: string;
  clinicRef: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postcode: string | null;
};

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The ways a date of birth is written: 1980-03-07, 07/03/1980, 7/3/1980, 7 March 1980, 7th March 1980. */
function dateForms(iso: string): RegExp[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return [];
  const [, y, m, d] = match as unknown as [string, string, string, string];
  const day = String(Number(d));
  const month = MONTHS[Number(m) - 1] ?? "";
  return [
    new RegExp(escape(iso), "g"),
    new RegExp(`\\b0?${day}[/.-]0?${Number(m)}[/.-]${y}\\b`, "g"),
    new RegExp(`\\b${day}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}(?:\\s*,)?\\s+${y}\\b`, "gi"),
    new RegExp(`\\b${month}\\s+${day}(?:st|nd|rd|th)?(?:\\s*,)?\\s+${y}\\b`, "gi"),
  ];
}

export const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export const UK_PHONE = /(?:\+44\s?\(?0?\)?\s?|\b0)(?:\d[\s-]?){8,9}\d\b/g;
export const UK_POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi;

export function redactNote(text: string, details: RedactionDetails): string {
  let out = text;
  const replaceWord = (value: string | null, placeholder: string) => {
    const v = value?.trim();
    if (!v || v.length < 2) return;
    // Letters and digits either side end the match, accented letters included (\b would not see them).
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(v).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu"), placeholder);
  };
  for (const pattern of dateForms(details.dateOfBirth)) out = out.replace(pattern, "[date of birth]");
  replaceWord(details.clinicRef, "[clinic reference]");
  replaceWord(details.addressLine1, "[address]");
  replaceWord(details.addressLine2, "[address]");
  replaceWord(details.postcode, "[postcode]");
  out = out.replace(EMAIL, "[email]");
  out = out.replace(UK_PHONE, "[phone]");
  out = out.replace(UK_POSTCODE, "[postcode]");
  if (details.phone) {
    const digits = details.phone.replace(/\D/g, "").replace(/^44/, "0");
    if (digits.length >= 9) out = out.replace(new RegExp(digits.split("").join("[\\s-]?"), "g"), "[phone]");
  }
  replaceWord(details.email, "[email]");
  replaceWord(details.lastName, "[surname]");
  // Case-sensitive, as names are written with a capital: "May" goes, "you may notice" stays.
  const first = details.firstName?.trim();
  if (first && first.length >= 2) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(first)}(?![\\p{L}\\p{N}])`, "gu"), "[first name]");
  // The city is common words in a note ("London"), so it is left: on its own it does not identify anyone.
  return out;
}

const CLINIC_REF = /\b[A-Z]{2,5}-?\d{3,6}\b/g;
const NHS_NUMBER = /\b\d{3}[\s-]?\d{3}[\s-]?\d{4}\b/g;
const NUMERIC_DATE = /\b\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})\b/g;
const WRITTEN_DATE = new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")})\\.?,?\\s+\\d{2,4}\\b`, "gi");

/**
 * For text typed by a clinician that is not about one known patient (a question across patients or
 * to the library): every email address, phone number, postcode, clinic reference, NHS number and
 * date is replaced, whoever it belongs to. Names are checked separately, by the database.
 */
export function scrubTypedText(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(UK_PHONE, "[phone]")
    .replace(UK_POSTCODE, "[postcode]")
    .replace(NHS_NUMBER, "[number]")
    .replace(CLINIC_REF, "[reference]")
    .replace(NUMERIC_DATE, "[date]")
    .replace(WRITTEN_DATE, "[date]");
}
