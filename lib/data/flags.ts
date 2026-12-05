import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

export const FLAG_STATUSES = ["new", "seen", "acting", "not_relevant"] as const;
export type FlagStatus = (typeof FLAG_STATUSES)[number];

export const FLAG_STATUS_LABELS: Record<FlagStatus, string> = {
  new: "New",
  seen: "Seen",
  acting: "Acting on it",
  not_relevant: "Not relevant",
};

export type RecordFlag = {
  id: string;
  patientId: string;
  markerId: string | null;
  rule: string;
  text: string;
  status: FlagStatus;
  statusBy: string | null;
  statusAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
};

type Row = {
  id: string;
  patient_id: string;
  marker_id: string | null;
  rule: string;
  text: string;
  status: string;
  status_by: string | null;
  status_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
};

const COLUMNS = "id, patient_id, marker_id, rule, text, status, status_by, status_at, first_seen_at, last_seen_at";

async function names(): Promise<Map<string, string>> {
  const supabase = await pendingClient();
  const { data } = await supabase.rpc("get_staff_directory");
  return new Map((data ?? []).map((p) => [p.staff_id, p.full_name]));
}

function toFlag(r: Row, staff: Map<string, string>): RecordFlag {
  return {
    id: r.id,
    patientId: r.patient_id,
    markerId: r.marker_id,
    rule: r.rule,
    text: r.text,
    status: (FLAG_STATUSES as readonly string[]).includes(r.status) ? (r.status as FlagStatus) : "new",
    statusBy: r.status_by ? (staff.get(r.status_by) ?? "A former team member") : null,
    statusAt: r.status_at,
    firstSeenAt: r.first_seen_at,
    lastSeenAt: r.last_seen_at,
  };
}

/** A patient's open flags (not cleared, not marked not relevant), newest first. Row-level security decides who sees them. */
export async function getPatientFlags(patientId: string): Promise<RecordFlag[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("record_flags")
    .select(COLUMNS)
    .eq("patient_id", patientId)
    .is("cleared_at", null)
    .neq("status", "not_relevant")
    .order("first_seen_at", { ascending: false })
    .limit(50);
  if (error) return [];
  const staff = await names();
  return (data as Row[]).map((r) => toFlag(r, staff));
}

export type FlaggedPatient = { patientId: string; name: string; clinicRef: string; flags: RecordFlag[] };

/** Every patient with open flags, those with new ones first. Only records the person can open. */
export async function getFlaggedPatients(onlyNew: boolean): Promise<FlaggedPatient[]> {
  const supabase = await pendingClient();
  let query = supabase.from("record_flags").select(COLUMNS).is("cleared_at", null).order("first_seen_at", { ascending: false }).limit(1000);
  query = onlyNew ? query.eq("status", "new") : query.neq("status", "not_relevant");
  const { data, error } = await query;
  if (error || !data?.length) return [];
  const rows = data as Row[];
  const ids = [...new Set(rows.map((r) => r.patient_id))];
  const [patients, staff] = await Promise.all([
    supabase.from("patient_profiles").select("id, first_name, last_name, clinic_ref").in("id", ids),
    names(),
  ]);
  const who = new Map((patients.data ?? []).map((p) => [p.id, p]));
  const byPatient = new Map<string, FlaggedPatient>();
  for (const r of rows) {
    const p = who.get(r.patient_id);
    if (!p) continue;
    const entry = byPatient.get(r.patient_id) ?? { patientId: r.patient_id, name: `${p.first_name} ${p.last_name}`, clinicRef: p.clinic_ref, flags: [] };
    entry.flags.push(toFlag(r, staff));
    byPatient.set(r.patient_id, entry);
  }
  const newest = (p: FlaggedPatient) => p.flags.reduce((a, f) => (f.firstSeenAt > a ? f.firstSeenAt : a), "");
  return [...byPatient.values()].sort((a, b) => {
    const an = a.flags.some((f) => f.status === "new") ? 0 : 1;
    const bn = b.flags.some((f) => f.status === "new") ? 0 : 1;
    return an - bn || newest(b).localeCompare(newest(a));
  });
}

/** How many flags are new, for the sidebar. */
export async function countNewFlags(): Promise<number> {
  const supabase = await pendingClient();
  const { count } = await supabase.from("record_flags").select("id", { count: "exact", head: true }).eq("status", "new").is("cleared_at", null);
  return count ?? 0;
}
