import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

export type PersonLink = { id: string; name: string; clinicRef: string };
export type Referrals = { by: PersonLink | null; source: string | null; referred: PersonLink[] };

/** Who referred this patient, and whom they have referred. Staff only, through row-level security. */
export async function getReferrals(patientId: string): Promise<Referrals> {
  const supabase = await pendingClient();
  const [own, theirs] = await Promise.all([
    supabase.from("patient_referrers").select("referred_by_patient_id, source").eq("patient_id", patientId).maybeSingle(),
    supabase.from("patient_referrers").select("patient_id").eq("referred_by_patient_id", patientId).order("created_at"),
  ]);
  if (own.error || theirs.error) throw new Error("Could not load the referrals.");
  const by = own.data?.referred_by_patient_id ?? null;
  const ids = [...theirs.data.map((r) => r.patient_id), ...(by ? [by] : [])];
  const people = ids.length ? await supabase.from("patient_profiles").select("id, first_name, last_name, clinic_ref").in("id", ids) : { data: [], error: null };
  if (people.error) throw new Error("Could not load the referrals.");
  const links = new Map(people.data.map((p) => [p.id, { id: p.id, name: `${p.first_name} ${p.last_name}`, clinicRef: p.clinic_ref }]));
  return { by: by ? (links.get(by) ?? null) : null, source: own.data?.source ?? null, referred: theirs.data.flatMap((r) => links.get(r.patient_id) ?? []) };
}
