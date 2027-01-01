"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { pendingClient } from "@/lib/supabase/pending";

export type ReferrerState = { error?: string; saved?: string };

const GENERIC = "That could not be saved. Please try again.";
const schema = z.object({
  patientId: z.uuid(),
  patient: z.string().trim().max(200, "Use 200 characters or fewer."),
  source: z.string().trim().max(200, "Use 200 characters or fewer."),
});

/** Text as an `ilike` pattern that matches itself, in any case. */
const exactly = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Records who referred a patient: another patient, by clinic reference or full name, or another source. Both empty clears it. */
export async function saveReferrer(_state: ReferrerState, formData: FormData): Promise<ReferrerState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin")) return { error: "Only doctors, PAs and admins record who referred a patient." };
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues.find((i) => i.code === "too_big")?.message ?? GENERIC };
  const { patientId, patient, source } = parsed.data;
  if (patient && source) return { error: "Give a patient or another source, not both." };

  const supabase = await pendingClient();
  let referrer: string | null = null;
  let who = source;
  if (patient) {
    const byRef = await supabase.from("patient_profiles").select("id, first_name, last_name, clinic_ref").is("archived_at", null).ilike("clinic_ref", exactly(patient)).limit(2);
    if (byRef.error) return { error: GENERIC };
    let found = byRef.data;
    if (found.length === 0) {
      // A name can split anywhere: "Mary Ann Smith" may be Mary + Ann Smith or Mary Ann + Smith.
      const words = patient.split(/\s+/);
      const splits = await Promise.all(
        words.slice(1).map((_, i) =>
          supabase
            .from("patient_profiles")
            .select("id, first_name, last_name, clinic_ref")
            .is("archived_at", null)
            .ilike("first_name", exactly(words.slice(0, i + 1).join(" ")))
            .ilike("last_name", exactly(words.slice(i + 1).join(" ")))
            .limit(2),
        ),
      );
      if (splits.some((s) => s.error)) return { error: GENERIC };
      found = [...new Map(splits.flatMap((s) => s.data ?? []).map((p) => [p.id, p])).values()];
    }
    if (found.length === 0) return { error: "No patient has that reference or full name. Check the spelling, or use their clinic reference." };
    if (found.length > 1) return { error: "More than one patient has that name. Use their clinic reference." };
    const match = found[0]!;
    referrer = match.id;
    who = `${match.first_name} ${match.last_name} (${match.clinic_ref})`;
    if (referrer === patientId) return { error: "That is this patient. Choose the person who referred them." };
  }

  const values = { referred_by_patient_id: referrer, source: source || null };
  const changed = await supabase.from("patient_referrers").update(values).eq("patient_id", patientId).select("id");
  if (changed.error) return { error: GENERIC };
  if (changed.data.length === 0 && (referrer || source)) {
    const added = await supabase.from("patient_referrers").insert({ patient_id: patientId, ...values });
    if (added.error) return { error: GENERIC };
  }
  revalidatePath(`/clinic/patients/${patientId}`);
  if (referrer) revalidatePath(`/clinic/patients/${referrer}`);
  return { saved: referrer || source ? `Saved: referred by ${who}.` : "Cleared who referred them." };
}
