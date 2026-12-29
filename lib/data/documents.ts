import "server-only";

import { firstOpens, recordMyOpens } from "@/lib/data/opens";
import type { DocumentKind, ReportType } from "@/lib/documents/constants";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

export type DocumentRow = {
  id: string;
  title: string;
  kind: DocumentKind;
  /** For a specialist test report (gut, DUTCH, OAT, DNA, toxins); null for every other document. */
  reportType: ReportType | null;
  createdAt: string;
  sharedWithPatient: boolean;
  sharedAt: string | null;
  /** When the patient or a guardian first opened it. Only filled for the team. */
  openedAt: string | null;
  /** The consultation letter this is the filed copy of, if it is one. */
  letterId: string | null;
};

/**
 * One patient's documents. In the portal row-level security returns only what is shared and, for a
 * lab report, released; in the clinic, everything on a patient the person can open. Archived ones
 * are left out either way.
 */
export async function listDocuments(patientId: string, { sharedOnly }: { sharedOnly: boolean }): Promise<DocumentRow[]> {
  const supabase = await pendingClient();
  let query = supabase
    .from("documents")
    .select("id, title, kind, report_type, created_at, shared_with_patient, shared_at, letter_id")
    .eq("patient_id", patientId)
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(200);
  if (sharedOnly) query = query.eq("shared_with_patient", true);
  const { data, error } = await query;
  if (error) throw new Error("Could not load the documents.");
  const opened = sharedOnly ? new Map<string, string>() : await firstOpens(patientId, "documents");
  return data.map((d) => ({
    id: d.id,
    title: d.title,
    kind: d.kind,
    reportType: (d.report_type as ReportType | null) ?? null,
    createdAt: d.created_at,
    sharedWithPatient: d.shared_with_patient,
    sharedAt: d.shared_at,
    openedAt: opened.get(d.id) ?? null,
    letterId: d.letter_id,
  }));
}

/**
 * A short-lived link to one document's file, through the person's own session: Storage serves the
 * file only when they can read its row. Staff opening a file is written to the activity log first.
 */
export async function signedDocumentUrl(
  documentId: string,
  opener: { logAs: "staff" } | { logAs: "patient"; patientId: string },
): Promise<string | null> {
  const supabase = await createClient();
  let query = supabase.from("documents").select("storage_path, patient_id").eq("id", documentId).is("archived_at", null);
  // In the portal, only the portal patient's shared documents: a team member who is also a patient
  // opens other patients' files from the clinic, where the view is logged.
  if (opener.logAs === "patient") query = query.eq("patient_id", opener.patientId).eq("shared_with_patient", true);
  const { data, error } = await query.maybeSingle();
  if (error || !data) return null;
  if (opener.logAs === "staff" && data.patient_id) {
    const logged = await supabase.rpc("log_record_view", { _patient: data.patient_id, _entity: "documents", _entity_id: documentId });
    if (logged.error) return null;
  }
  const signed = await supabase.storage.from("documents").createSignedUrl(data.storage_path, 60);
  if (signed.error) return null;
  if (opener.logAs === "patient") await recordMyOpens("documents", [documentId]);
  return signed.data.signedUrl;
}
