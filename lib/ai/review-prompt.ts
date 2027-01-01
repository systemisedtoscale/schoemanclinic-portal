import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { HOUSE_RULES } from "@/lib/ai/claude";
import { libraryBlock, libraryForAi, libraryHref } from "@/lib/ai/library";
import { recordForAi, type RecordSource } from "@/lib/ai/record";
import { REVIEW_KINDS, REVIEW_KIND_LABELS } from "@/lib/ai/review-kinds";
import type { Database } from "@/lib/database.types";
import { getPatientTrends } from "@/lib/data/trends";
import { formatRange } from "@/lib/format";
import type { PendingDatabase } from "@/lib/supabase/pending";

/**
 * One whole-record review, built the same way whether a doctor asks for it or the nightly job does:
 * the record (with the patient's name and contact details taken out), every numeric result over the
 * years as trend lines, the clinic's library, and what the doctors' verdicts on earlier reviews say.
 */

export const reviewSchema = z.object({
  items: z.array(z.object({ kind: z.enum(REVIEW_KINDS), title: z.string(), detail: z.string(), sources: z.array(z.string()) })),
});

export type ReviewItem = { kind: (typeof REVIEW_KINDS)[number]; title: string; detail: string; sources: RecordSource[] };

const REVIEW_RULES = `You are reviewing one patient's whole record for their doctor, looking for what a busy doctor could miss over years of care. The patient may have had symptoms for a long time; trends across many results matter more than any single value.

List at most 8 points worth the doctor's closer look, most important first. Each point is one of:
- pattern: a trend across results over time, including slow change while every result is still "in range".
- link: a possible connection between results, symptoms, medicines, supplements, diagnoses, wearables or environment, in time order (for example a value changing after a medicine started).
- gap: a test, follow-up or piece of history that seems to be missing given the rest of the record.
- check: something in the record that looks inconsistent or worth confirming.

For each point: a short title (under 12 words), then two to four sentences of detail saying what you noticed and why it may matter, citing the ids it rests on. These are suggestions for the doctor to consider, never a diagnosis or an instruction, and never a promise about outcomes. Do not repeat what the record shows the doctor has already acted on. If nothing stands out, return no points rather than inventing any. List in "sources" every id the point cites.`;

export type BuiltReview = {
  system: { type: "text"; text: string; cache_control?: { type: "ephemeral" } }[];
  user: string;
  sources: Map<string, RecordSource>;
};

/** How the clinic's doctors have judged earlier points, by kind, so Claude leans towards what helps. */
async function feedbackGuidance(client: SupabaseClient<PendingDatabase>): Promise<string> {
  const { data } = await client.rpc("review_feedback_summary");
  const rows = (data ?? []).filter((r) => r.useful + r.not_relevant >= 5);
  if (rows.length === 0) return "";
  const lines = rows.map((r) => {
    const label = REVIEW_KIND_LABELS[r.kind as (typeof REVIEW_KINDS)[number]] ?? r.kind;
    return `- ${label} (${r.kind}): ${r.useful} marked useful, ${r.not_relevant} not relevant`;
  });
  return `\n\nHow this clinic's doctors have judged earlier points. Offer more of the kinds they find useful, and only the strongest of the kinds they often mark not relevant:\n${lines.join("\n")}`;
}

export async function buildReview(patientId: string, client: SupabaseClient<PendingDatabase>): Promise<BuiltReview | null> {
  const [record, trends, docs, guidance] = await Promise.all([
    recordForAi(patientId, { anonymous: true, client }),
    getPatientTrends(patientId, client as unknown as SupabaseClient<Database>),
    libraryForAi(["protocol", "prescription", "guide", "training", "research", "other"], 200_000, client),
    feedbackGuidance(client),
  ]);
  if (!record) return null;
  const base = `/clinic/patients/${patientId}`;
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
  docs.forEach((d, i) => sources.set(`K${i + 1}`, { id: `K${i + 1}`, label: `Library: ${d.title}`, href: libraryHref(d) }));
  const library = libraryBlock(docs);
  return {
    system: [
      { type: "text", text: `${HOUSE_RULES}\n\n${REVIEW_RULES}${guidance}` },
      { type: "text", text: `The clinic's library (cite as [K1], [K2]...):\n${library.text || "(empty)"}`, cache_control: { type: "ephemeral" } },
    ],
    user: `The patient's record:\n\n${record.text}${trendLines ? `\n\n[T] Every numeric result over time, oldest first (date value):\n${trendLines}` : ""}\n\nReview the whole record.`,
    sources,
  };
}

/** Claude's points, trimmed, with each cited id turned into a link the screen can show. */
export function finishItems(parsed: z.infer<typeof reviewSchema>, sources: Map<string, RecordSource>): ReviewItem[] {
  return parsed.items.slice(0, 8).map((item) => ({
    kind: item.kind,
    title: item.title.trim().slice(0, 200),
    detail: item.detail.trim().slice(0, 2000),
    sources: [...new Set(item.sources)].map((s) => sources.get(s)).filter((s): s is RecordSource => Boolean(s)),
  }));
}
