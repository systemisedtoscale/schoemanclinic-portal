import { SPECIALITIES, SPECIALITY_KEYS, type Speciality } from "@/lib/letters/specialities";

/**
 * The specialities a call mentioned referring the patient to. Plain rules over the transcript, on Clinic Hub's
 * own server: no AI, and nothing is sent anywhere. It needs words about a referral to come and a speciality in
 * the same sentence, or the speciality in the sentence straight after. Referrals in the past and ones ruled out
 * are left alone. It can miss one or notice one wrongly: the doctor only ever sees a suggestion to dismiss.
 */
export function referralMentions(transcript: string): Speciality[] {
  const sentences = transcript
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/^[ \t]*Speaker [^:\n]{1,20}:[ \t]*/gim, "")
    .replace(/\b(Dr|Mr|Mrs|Ms|Prof)\./g, "$1")
    .split(/(?<=[.?!])\s+|\n+/);
  const found = new Set<Speciality>();
  sentences.forEach((sentence, i) => {
    if (RULED_OUT.test(sentence.replace(SUGGESTION, " "))) return;
    const here = named(sentence);
    if (here.length > 0) {
      if (REFER.test(sentence) || SEE_SOMEONE.test(sentence)) here.forEach((s) => found.add(s));
    } else if (REFER.test(sentence)) {
      const next = sentences[i + 1] ?? "";
      if (!RULED_OUT.test(next) && !PAST.test(next)) named(next).forEach((s) => found.add(s));
    }
  });
  return SPECIALITY_KEYS.filter((s) => found.has(s));
}

const named = (text: string) => SPECIALITY_KEYS.filter((key) => SPECIALITIES[key].words.test(text));

const PAST = /\b(?:was|were|been|had|already|previously|got)\s+(?:[\w']+\s+){0,2}referred\b|\breferred (?:me|by)\b/i;
/** Refer, referring, a referral; "referred" only when it is still to come ("get you referred"). */
const REFER = new RegExp(String.raw`^(?!.*(?:${PAST.source})).*\b(?:re-?)?refer(?:s|ring|rals?|red)?\b`, "is");
/** "I'd like you to see a cardiologist", "I'll write to the cardiologist". */
const SEE_SOMEONE = /\b(?:like|want|need|should|ought|recommend|suggest|advise|arrange|get)\b[^,;]{0,40}\b(?:see|seen by|assessed by|reviewed by)\b|\b(?:i'll|i will|we'll|we will|going to|let me)\s+(?:send you to|write to|get you in with|book you in with)\b/i;
/** "Why don't we refer you" is an offer, not a no. */
const SUGGESTION = /\b(?:why don't|why not|shouldn't) (?:we|i)?\b/gi;
const RULED_OUT =
  /(?:\b(?:not|no need|never|without|instead of|rather than)|n't)\s+(?:(?!(?:but|and|so|then|because)\b)[\w']+\s+){0,5}(?:refer(?:ring|rals?|red)?|see|seen)\b/i;
