import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

export const TIMELINE_KINDS = ["results", "medicines", "diagnoses", "notes", "letters", "appointments"] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export type TimelineEvent = {
  date: string;
  kind: TimelineKind;
  title: string;
  detail: string | null;
  href: string | null;
  /** Results with a value out of range: drawn so the eye finds them. */
  notable: boolean;
};

const OUT = new Set(["low", "high", "critical"]);

/**
 * One patient's whole record on one dated line, newest first: results, medicines and supplements
 * started, diagnoses, signed notes and letters, and appointments that happened. Read through the
 * person's session, so row-level security decides what is on it.
 */
export async function getRecordTimeline(patientId: string): Promise<TimelineEvent[]> {
  const supabase = await pendingClient();
  const base = `/clinic/patients/${patientId}`;
  const [reports, medicines, diagnoses, notes, letters, appointments] = await Promise.all([
    supabase
      .from("lab_reports")
      .select("id, sample_date, received_at, external_lab_name, released_at, results(flag, marker:markers(name))")
      .eq("patient_id", patientId)
      .is("archived_at", null)
      .limit(500),
    supabase.from("medications").select("name, dose, kind, status, start_date").eq("patient_id", patientId).is("archived_at", null).limit(500),
    supabase.from("diagnoses").select("label, status, diagnosed_on, created_at").eq("patient_id", patientId).is("archived_at", null).limit(500),
    supabase.from("clinical_notes").select("id, title, created_at").eq("patient_id", patientId).eq("status", "signed").is("archived_at", null).limit(1000),
    supabase.from("letters").select("id, title, letter_date").eq("patient_id", patientId).eq("status", "signed").is("archived_at", null).limit(500),
    supabase.from("appointments").select("type, starts_at, status").eq("patient_id", patientId).in("status", ["completed", "booked", "confirmed"]).lte("starts_at", new Date().toISOString()).limit(1000),
  ]);
  if ([reports, medicines, diagnoses, notes, letters, appointments].some((r) => r.error)) throw new Error("Could not load the timeline.");

  const events: TimelineEvent[] = [];
  for (const r of reports.data ?? []) {
    const results = (r.results ?? []) as { flag: string | null; marker: { name: string } | null }[];
    const out = results.filter((x) => x.flag && OUT.has(x.flag)).map((x) => x.marker?.name ?? "Marker");
    events.push({
      date: r.sample_date ?? r.received_at.slice(0, 10),
      kind: "results",
      title: `Blood results${r.external_lab_name ? ` from ${r.external_lab_name}` : ""}`,
      detail: `${results.length} ${results.length === 1 ? "result" : "results"}${out.length ? `; out of range: ${out.join(", ")}` : "; none out of range"}${r.released_at ? "" : ". Not released to the patient"}`,
      href: `/clinic/results/${r.id}`,
      notable: out.length > 0,
    });
  }
  for (const m of medicines.data ?? []) {
    events.push({
      date: m.start_date,
      kind: "medicines",
      title: `${m.kind === "supplement" ? "Supplement" : "Medicine"} started: ${m.name}${m.dose ? ` ${m.dose}` : ""}`,
      detail: m.status === "active" ? null : `Now ${m.status}`,
      href: `${base}#medications`,
      notable: false,
    });
  }
  for (const d of diagnoses.data ?? []) {
    events.push({
      date: d.diagnosed_on ?? d.created_at.slice(0, 10),
      kind: "diagnoses",
      title: `Diagnosis: ${d.label}`,
      detail: `Now ${d.status.replace(/_/g, " ")}${d.diagnosed_on ? "" : " (date recorded, not diagnosed)"}`,
      href: `${base}#diagnoses`,
      notable: false,
    });
  }
  for (const n of notes.data ?? []) events.push({ date: n.created_at.slice(0, 10), kind: "notes", title: `Note: ${n.title}`, detail: null, href: `${base}#notes`, notable: false });
  for (const l of letters.data ?? []) events.push({ date: l.letter_date, kind: "letters", title: `Letter: ${l.title}`, detail: null, href: `${base}/letters/${l.id}`, notable: false });
  for (const a of appointments.data ?? [])
    events.push({ date: a.starts_at.slice(0, 10), kind: "appointments", title: a.type, detail: a.status === "completed" ? null : "Not marked as held", href: null, notable: false });

  return events.sort((a, b) => b.date.localeCompare(a.date));
}
