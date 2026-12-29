"use server";

import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { AI_MODEL, aiError, claude, HOUSE_RULES, isAssistantOn } from "@/lib/ai/claude";
import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { getMyStaffId } from "@/lib/data/patient-record";
import { redactNote } from "@/lib/letters/redact";
import type { NoteFormState } from "@/lib/notes/actions";
import { composeNote, fieldsFor, NOTE_GROUPS, type NoteSections } from "@/lib/notes/structure";
import { pendingClient } from "@/lib/supabase/pending";

/** The boxes the assistant may fill: text boxes only, never the follow-up brief, admin tasks or further notes. */
const FILLABLE = NOTE_GROUPS.filter((g) => !g.custom).flatMap((g) => g.fields.map((f) => f.key)).filter((k) => k !== "further_notes");
const MAX_SOURCE = 60_000;

/**
 * Fills the empty boxes of the author's own draft from the text of a recorded call (Dr Schoeman, 29 December
 * 2026). Only what was said goes in: a box the call did not touch stays empty, and a box the doctor already
 * wrote in is never changed. The patient's details are taken out of the text before it leaves Clinic Hub
 * (lib/letters/redact.ts); the use is logged without the text. The doctor reads, edits and signs.
 */
export async function fillDraftFromTranscript(_state: NoteFormState, formData: FormData): Promise<NoteFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isStaff) return { error: "Please sign in again." };
  if (!isAssistantOn()) return { error: "The assistant is switched off until the clinic's Anthropic account is set up." };
  const noteId = z.uuid().safeParse(formData.get("noteId"));
  const patientId = z.uuid().safeParse(formData.get("patientId"));
  if (!noteId.success || !patientId.success) return { error: "That draft could not be found." };
  if (!(await allowAuthAttempt("assistant", user.email))) return { error: "Too many requests in the last hour. Please try again later." };

  const supabase = await pendingClient();
  const [note, patient] = await Promise.all([
    supabase.from("clinical_notes").select("id, body, sections, status, author_id").eq("id", noteId.data).eq("patient_id", patientId.data).maybeSingle(),
    supabase.from("patient_profiles").select("first_name, last_name, date_of_birth, clinic_ref, contact_email, contact_phone, address_line1, address_line2, city, postcode, sex").eq("id", patientId.data).maybeSingle(),
  ]);
  const mine = await getMyStaffId(user.id);
  if (!note.data || !patient.data || note.data.status !== "draft" || !mine || note.data.author_id !== mine) return { error: "Only a draft you wrote can be filled." };
  const existing = (note.data.sections && typeof note.data.sections === "object" && !Array.isArray(note.data.sections) ? note.data.sections : {}) as NoteSections;
  const source = (typeof existing.further_notes === "string" && existing.further_notes.trim() ? existing.further_notes : note.data.body).trim();
  if (source.length < 200) return { error: "There is not enough text in this draft to fill the boxes from." };

  const p = patient.data;
  const details = { firstName: p.first_name, lastName: p.last_name, dateOfBirth: p.date_of_birth, clinicRef: p.clinic_ref, email: p.contact_email, phone: p.contact_phone, addressLine1: p.address_line1, addressLine2: p.address_line2, city: p.city, postcode: p.postcode };
  const text = redactNote(source, details).slice(0, MAX_SOURCE);

  const wanted = new Set(fieldsFor({ key: "all", title: "", fields: NOTE_GROUPS.flatMap((g) => (g.custom ? [] : g.fields)) }, p.sex).map((f) => f.key));
  const keys = FILLABLE.filter((k) => wanted.has(k) && !existing[k]?.trim());
  if (keys.length === 0) return { error: "Every box already has text." };
  const { error: logError } = await supabase.rpc("log_ai_use", { _kind: "fill_note", _patient: patientId.data, _model: AI_MODEL });
  if (logError) return { error: "You cannot use the assistant on this record." };
  const schema = z.object(Object.fromEntries(keys.map((k) => [k, z.string()])));
  const labels = NOTE_GROUPS.flatMap((g) => g.fields).filter((f) => keys.includes(f.key));
  try {
    const response = await claude().beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 8000,
      system: `${HOUSE_RULES}\nYou are given the text of a recorded consultation, with the patient's identifying details already taken out. Fill in the boxes of the clinic's consultation note from it. Write only what was said in the call, in short clinical British English, in the doctor's voice. Never add, infer or advise. A box the call did not cover must be an empty string. Anything in square brackets is a placeholder: keep it as it is. The doctor will check and correct everything before signing.\nThe boxes:\n${labels.map((f) => `- ${f.key}: ${f.label}${f.hint ? ` (${f.hint})` : ""}`).join("\n")}`,
      output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
      messages: [{ role: "user", content: `Text of the call:\n\n${text}` }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return { error: "No boxes came back. Try again, or fill them by hand." };
    const out = response.parsed_output as Record<string, string>;
    const merged: NoteSections = { ...existing };
    let filled = 0;
    for (const k of keys) {
      const value = (out[k] ?? "").trim().slice(0, 10_000);
      if (value) {
        merged[k] = value;
        filled += 1;
      }
    }
    if (filled === 0) return { error: "The call did not cover any of the empty boxes." };
    // The call's text stays in Further notes to check against.
    if (!merged.further_notes) merged.further_notes = source;
    const { data, error } = await supabase
      .from("clinical_notes")
      .update({ sections: merged, body: composeNote(merged) })
      .eq("id", noteId.data)
      .eq("patient_id", patientId.data)
      .eq("status", "draft")
      .select("id");
    if (error || !data?.length) return { error: "Only the author can change a draft." };
    revalidatePath(`/clinic/patients/${patientId.data}`);
    return { saved: `${filled} ${filled === 1 ? "box" : "boxes"} filled from the call. Read each one, correct it and sign.` };
  } catch (error) {
    return { error: aiError(error) };
  }
}
