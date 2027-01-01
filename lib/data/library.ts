import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

/** Names of the team by staff id, for who wrote and who decided. */
export async function staffNames(): Promise<Map<string, string>> {
  const { data } = await (await pendingClient()).rpc("get_staff_directory");
  return new Map((data ?? []).map((p) => [p.staff_id, p.full_name]));
}

/** How many versions wait for this person's approval. Nobody but an approver has any. */
export async function countLibraryWaiting(): Promise<number> {
  const { data } = await (await pendingClient()).rpc("library_waiting_count");
  return data ?? 0;
}

export type OpenVersion = { id: string; title: string; kind: string; status: string; addedBy: string; documentId: string | null; at: string };

/** What the person is working on and what waits for them: row-level security returns only those. */
export async function getOpenVersions(): Promise<OpenVersion[]> {
  const { data } = await (await pendingClient())
    .from("library_versions")
    .select("id, title, kind, status, added_by, document_id, submitted_at, updated_at")
    .in("status", ["draft", "waiting", "declined"])
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(200);
  return (data ?? []).map((v) => ({ id: v.id, title: v.title, kind: v.kind, status: v.status, addedBy: v.added_by, documentId: v.document_id, at: v.submitted_at ?? v.updated_at }));
}
