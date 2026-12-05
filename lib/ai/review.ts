"use server";

import { revalidatePath } from "next/cache";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

import { AI_MODEL, aiError, claude, isAssistantOn } from "@/lib/ai/claude";
import { buildReview, finishItems, reviewSchema, type ReviewItem } from "@/lib/ai/review-prompt";
import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { getMyStaffId } from "@/lib/data/patient-record";
import { pendingClient } from "@/lib/supabase/pending";

async function doctor() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isStaff || !user.roles.includes("doctor")) return null;
  return user;
}

/**
 * Claude reads the whole record (redacted as for the assistant, with every result over the years
 * as trend lines) and lists what is worth a closer look, each point citing its sources. The review
 * is saved for the doctors who can open the record; the use is logged without its content.
 */
export async function reviewRecord(patientId: string): Promise<{ error?: string }> {
  const user = await doctor();
  if (!user) return { error: "Only doctors can review a whole record." };
  if (!isAssistantOn()) return { error: "The assistant is switched off until the clinic's Anthropic account is set up." };
  const id = z.uuid().safeParse(patientId);
  if (!id.success) return { error: "That record could not be found." };
  if (!(await allowAuthAttempt("record-review", user.email))) return { error: "Too many reviews in the last hour. Please try again later." };
  const staffId = await getMyStaffId(user.id);
  const supabase = await pendingClient();
  // One review of a record every ten minutes is plenty: the record rarely changes faster.
  const recent = await supabase.from("record_reviews").select("created_at").eq("patient_id", id.data).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (recent.data && Date.now() - Date.parse(recent.data.created_at) < 10 * 60_000) return { error: "This record was reviewed in the last ten minutes. Please wait before reviewing it again." };
  if (!staffId) return { error: "That record could not be found." };
  const built = await buildReview(id.data, supabase);
  if (!built) return { error: "That record could not be found." };
  const base = `/clinic/patients/${id.data}`;

  const logged = await supabase.rpc("log_ai_use", { _kind: "review_record", _patient: id.data, _model: AI_MODEL });
  if (logged.error) return { error: "You cannot review this record." };

  let items: ReviewItem[];
  try {
    const response = await claude().beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 12000,
      system: built.system,
      output_config: { effort: "high", format: betaZodOutputFormat(reviewSchema) },
      messages: [{ role: "user", content: built.user }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return { error: "No review came back. Please try again." };
    items = finishItems(response.parsed_output, built.sources);
  } catch (error) {
    return { error: aiError(error) };
  }

  const saved = await supabase.rpc("save_record_review", { _patient: id.data, _model: AI_MODEL, _items: items });
  if (saved.error) return { error: "The review could not be saved. Please try again." };
  revalidatePath(base);
  revalidatePath(`${base}/trends`);
  return {};
}

const feedbackSchema = z.object({ reviewId: z.uuid(), itemNo: z.number().int().min(0).max(19), verdict: z.enum(["useful", "not_relevant"]) });

/** A doctor's verdict on one point: useful or not relevant. Their own, and they can change it. */
export async function markReviewItem(input: { reviewId: string; itemNo: number; verdict: "useful" | "not_relevant" }): Promise<{ error?: string }> {
  const user = await doctor();
  if (!user) return { error: "Only doctors mark review points." };
  const parsed = feedbackSchema.safeParse(input);
  if (!parsed.success) return { error: "That could not be saved." };
  const staffId = await getMyStaffId(user.id);
  if (!staffId) return { error: "That could not be saved." };
  const supabase = await pendingClient();
  const existing = await supabase
    .from("record_review_feedback")
    .select("id")
    .eq("review_id", parsed.data.reviewId)
    .eq("item_no", parsed.data.itemNo)
    .eq("staff_id", staffId)
    .maybeSingle();
  const update = () =>
    supabase.from("record_review_feedback").update({ verdict: parsed.data.verdict }).eq("review_id", parsed.data.reviewId).eq("item_no", parsed.data.itemNo).eq("staff_id", staffId);
  let result = existing.data
    ? await update()
    : await supabase.from("record_review_feedback").insert({ review_id: parsed.data.reviewId, item_no: parsed.data.itemNo, verdict: parsed.data.verdict, staff_id: staffId });
  // Two quick clicks: the first saved it, so change it instead.
  if (result.error?.code === "23505") result = await update();
  if (result.error) return { error: "That could not be saved." };
  return {};
}
