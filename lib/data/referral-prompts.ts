import "server-only";

import { readSpeciality, type Speciality } from "@/lib/letters/specialities";
import { pendingClient } from "@/lib/supabase/pending";

export type ReferralPrompt = { id: string; noteId: string; noteTitle: string; speciality: Speciality };

const COLUMNS = "id, note_id, speciality, letter_id, dismissed_at, note:clinical_notes!referral_prompts_note_id_fkey(title, archived_at), letter:letters!referral_prompts_letter_id_fkey(archived_at)" as const;

/**
 * Referrals a recorded call mentioned that a doctor has neither started nor dismissed. One whose draft letter was
 * discarded is open again. Row-level security shows them to doctors only.
 */
export async function listReferralPrompts(patientId: string): Promise<ReferralPrompt[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("referral_prompts").select(COLUMNS).eq("patient_id", patientId).is("dismissed_at", null).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error("Could not load the referral prompts.");
  return data.flatMap((p) => {
    const speciality = readSpeciality(p.speciality);
    if (!speciality || !p.note || p.note.archived_at || (p.letter_id && !p.letter?.archived_at)) return [];
    return [{ id: p.id, noteId: p.note_id, noteTitle: p.note.title, speciality }];
  });
}

/** The speciality a letter was started for, when it came from a prompt. */
export async function getLetterSpeciality(letterId: string): Promise<Speciality | null> {
  const supabase = await pendingClient();
  const { data } = await supabase.from("referral_prompts").select("speciality").eq("letter_id", letterId).limit(1).maybeSingle();
  return readSpeciality(data?.speciality);
}
