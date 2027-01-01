import "server-only";

import type { ConsentType } from "@/lib/consents/constants";
import type { ResearchChoice } from "@/lib/consents/research";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

export type ConsentState = { granted: boolean; version: string; changedAt: string };

/** The current choice for each consent: the latest row of each kind. Missing means never asked. */
export async function getConsents(patientId: string): Promise<Partial<Record<ConsentType, ConsentState>>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("consents")
    .select("consent_type, granted, version, changed_at")
    .eq("patient_id", patientId)
    .order("changed_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load the consents.");
  const current: Partial<Record<ConsentType, ConsentState>> = {};
  for (const row of data) {
    if (!current[row.consent_type]) current[row.consent_type] = { granted: row.granted, version: row.version, changedAt: row.changed_at };
  }
  return current;
}

export type ResearchState = { choice: ResearchChoice; version: string; changedAt: string; inPerson: boolean; recordedBy: string | null };

/**
 * The current research choice, or null when never asked. Named research counts only when it was recorded in
 * the same moment as the latest yes to anonymised research, so a later answer to that alone ends it.
 */
export async function getResearchChoice(patientId: string): Promise<ResearchState | null> {
  const supabase = await pendingClient();
  const latest = (type: "research" | "research_named") =>
    supabase
      .from("consents")
      .select("granted, version, changed_at, recorded_by, in_person")
      .eq("patient_id", patientId)
      .eq("consent_type", type)
      .order("changed_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
  const [research, named] = await Promise.all([latest("research"), latest("research_named")]);
  if (research.error || named.error) throw new Error("Could not load the research choice.");
  const r = research.data;
  if (!r) return null;
  const isNamed = Boolean(r.granted && named.data?.granted && named.data.changed_at === r.changed_at);
  // Only staff can read the directory, and only a choice given in person names one of them.
  const people = r.in_person && r.recorded_by ? (await supabase.rpc("get_staff_directory")).data : null;
  return {
    choice: !r.granted ? "none" : isNamed ? "named" : "anonymised",
    version: r.version,
    changedAt: r.changed_at,
    inPerson: r.in_person,
    recordedBy: people?.find((p) => p.profile_id === r.recorded_by)?.full_name ?? null,
  };
}
