export type SearchTerms = { words: string[]; dateOfBirth: string | null };

/** A date typed the British way, 14/03/1974, 14-3-1974 or 14.03.1974, as 1974-03-14. Null if it is not a real date. */
function typedDate(raw: string): string | null {
  const match = /^\s*(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4})\s*$/.exec(raw);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * What to look for from what somebody typed: a date of birth, or words that must each match the
 * patient's first name, last name or clinic reference. Words are reduced to letters, numbers,
 * apostrophes and hyphens, so they cannot change a database filter. Null if there is too little.
 */
export function searchTerms(raw: string): SearchTerms | null {
  const typed = raw.slice(0, 80);
  const dateOfBirth = typedDate(typed);
  if (dateOfBirth) return { words: [], dateOfBirth };
  const words = typed
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .slice(0, 6);
  if (words.join("").replace(/[^\p{L}\p{N}]/gu, "").length < 2) return null;
  return { words, dateOfBirth: null };
}

/** The same rule for patients already on the screen. */
export function matchesPatient(patient: { name: string; clinicRef: string; dateOfBirth: string }, terms: SearchTerms): boolean {
  if (terms.dateOfBirth) return patient.dateOfBirth === terms.dateOfBirth;
  const text = `${patient.name} ${patient.clinicRef}`.toLowerCase();
  return terms.words.every((word) => text.includes(word.toLowerCase()));
}
