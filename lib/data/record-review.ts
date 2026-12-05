import "server-only";

import { z } from "zod";

import { REVIEW_KINDS, type ReviewKind } from "@/lib/ai/review-kinds";
import { pendingClient } from "@/lib/supabase/pending";

export type SavedReview = {
  id: string;
  createdAt: string;
  /** Null for a review Clinic Hub asked for overnight. */
  requestedBy: string | null;
  items: { kind: ReviewKind; title: string; detail: string; sources: { id: string; label: string; href: string }[] }[];
  /** This doctor's verdict on each point, by its number. */
  mine: Record<number, "useful" | "not_relevant">;
};

const itemsSchema = z.array(
  z.object({
    kind: z.enum(REVIEW_KINDS),
    title: z.string(),
    detail: z.string(),
    sources: z.array(z.object({ id: z.string(), label: z.string(), href: z.string().startsWith("/clinic/") })),
  }),
);

/**
 * The latest review of a record, for a doctor; null for anyone else (row-level security returns
 * nothing) or when there is none yet.
 */
export async function getLatestReview(patientId: string, myStaffId: string | null): Promise<SavedReview | null> {
  const supabase = await pendingClient();
  const { data } = await supabase
    .from("record_reviews")
    .select("id, created_at, requested_by, source, items")
    .eq("patient_id", patientId)
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const items = itemsSchema.safeParse(data.items);
  if (!items.success) return null;
  const [feedback, directory] = await Promise.all([
    myStaffId
      ? supabase.from("record_review_feedback").select("item_no, verdict").eq("review_id", data.id).eq("staff_id", myStaffId)
      : Promise.resolve({ data: [] as { item_no: number; verdict: string }[] }),
    supabase.rpc("get_staff_directory"),
  ]);
  const mine: SavedReview["mine"] = {};
  for (const f of feedback.data ?? []) if (f.verdict === "useful" || f.verdict === "not_relevant") mine[f.item_no] = f.verdict;
  return {
    id: data.id,
    createdAt: data.created_at,
    requestedBy: data.requested_by ? ((directory.data ?? []).find((p) => p.staff_id === data.requested_by)?.full_name ?? "A former team member") : null,
    items: items.data,
    mine,
  };
}
