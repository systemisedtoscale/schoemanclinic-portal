"use server";

import { revalidatePath } from "next/cache";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

import { AI_MODEL, aiError, claude, HOUSE_RULES, isAssistantOn } from "@/lib/ai/claude";
import { libraryBlock, libraryForAi } from "@/lib/ai/library";
import { recordForAi, type RecordSource } from "@/lib/ai/record";
import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { getMyStaffId } from "@/lib/data/patient-record";
import { getPatientTrends } from "@/lib/data/trends";
import { formatRange } from "@/lib/format";
import { REVIEW_KINDS } from "@/lib/ai/review-kinds";
import { pendingClient } from "@/lib/supabase/pending";

const itemSchema = z.object({
  kind: z.enum(REVIEW_KINDS),
  title: z.string(),
  detail: z.string(),
  sources: z.array(z.string()),
});
const reviewSchema = z.object({ items: z.array(itemSchema) });

const REVIEW_RULES = `You are reviewing one patient's whole record for their doctor, looking for what a busy doctor could miss over years of care. The patient may have had symptoms for a long time; trends across many results matter more than any single value.

List at most 8 points worth the doctor's closer look, most important first. Each point is one of:
- pattern: a trend across results over time, including slow change while every result is still "in range".
- link: a possible connection between results, symptoms, medicines, supplements, diagnoses, wearables or environment, in time order (for example a value changing after a medicine started).
- gap: a test, follow-up or piece of history that seems to be missing given the rest of the record.
- check: something in the record that looks inconsistent or worth confirming.

For each point: a short title (under 12 words), then two to four sentences of detail saying what you noticed and why it may matter, citing the ids it rests on. These are suggestions for the doctor to consider, never a diagnosis or an instruction, and never a promise about outcomes. Do not repeat what the record shows the doctor has already acted on. If nothing stands out, return no points rather than inventing any. List in "sources" every id the point cites.`;

export type ReviewItem = { kind: (typeof REVIEW_KINDS)[number]; title: string; detail: string; sources: RecordSource[] };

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
  const [record, trends] = await Promise.all([recordForAi(id.data, { anonymous: true }), getPatientTrends(id.data)]);
  if (!record || !staffId) return { error: "That record could not be found." };

  const base = `/clinic/patients/${id.data}`;
  const trendLines = trends
    .filter((t) => t.points.length > 0)
    .map((t) => {
      const points = t.points.slice(-30).map((p) => `${p.date} ${p.value}${p.flag && p.flag !== "normal" ? ` (${p.flag})` : ""}`);
      const flags = t.flags.map((f) => f.text).join("; ");
      const left = t.otherUnits.length ? ` | ${t.otherUnits.length} more in another unit, left out` : "";
      return `${t.name} (${t.unit ?? "no unit"}, range ${formatRange(t.refLow, t.refHigh)}): ${points.join("; ")}${flags ? ` | rules noticed: ${flags}` : ""}${left}`;
    })
    .join("\n")
    .slice(0, 60_000);
  const sources = new Map(record.sources);
  if (trendLines) sources.set("T", { id: "T", label: "Every result over time", href: `${base}/trends` });

  const logged = await supabase.rpc("log_ai_use", { _kind: "review_record", _patient: id.data, _model: AI_MODEL });
  if (logged.error) return { error: "You cannot review this record." };

  const docs = await libraryForAi(["protocol", "guide", "research", "other"], 200_000);
  const library = libraryBlock(docs);
  const libraryDocs = new Map(docs.map((d, i) => [`K${i + 1}`, { id: `K${i + 1}`, label: `Library: ${d.title}`, href: "/clinic/library" }]));

  let items: ReviewItem[];
  try {
    const response = await claude().beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 12000,
      system: [
        { type: "text", text: `${HOUSE_RULES}\n\n${REVIEW_RULES}` },
        { type: "text", text: `The clinic's library (cite as [K1], [K2]...):\n${library.text || "(empty)"}`, cache_control: { type: "ephemeral" } },
      ],
      output_config: { effort: "high", format: betaZodOutputFormat(reviewSchema) },
      messages: [
        {
          role: "user",
          content: `The patient's record:\n\n${record.text}${trendLines ? `\n\n[T] Every numeric result over time, oldest first (date value):\n${trendLines}` : ""}\n\nReview the whole record.`,
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return { error: "No review came back. Please try again." };
    items = response.parsed_output.items.slice(0, 8).map((item) => ({
      kind: item.kind,
      title: item.title.trim().slice(0, 200),
      detail: item.detail.trim().slice(0, 2000),
      sources: [...new Set(item.sources)].map((s) => sources.get(s) ?? libraryDocs.get(s)).filter((s): s is RecordSource => Boolean(s)),
    }));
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
