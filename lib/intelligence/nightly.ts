import "server-only";

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { AI_MODEL, claude, HOUSE_RULES, isOvernightOn } from "@/lib/ai/claude";
import { firstNamePattern } from "@/lib/ai/first-name";
import type { RecordSource } from "@/lib/ai/record";
import { buildReview, finishItems, reviewSchema } from "@/lib/ai/review-prompt";
import { getPatientTrends } from "@/lib/data/trends";
import { addDays, londonDate } from "@/lib/format";
import { redactNote } from "@/lib/letters/redact";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * Every night Clinic Hub looks again at what is new (lib docs: supabase/migrations/20261216120000):
 *
 *   1. Flags: for every patient with a new result or newly signed note, the trend rules run again and
 *      the record's flags are brought up to date. No AI.
 *   2. Research: the day's research figures are recorded, for patients who agreed.
 *   3. Overnight reviews and the weekly digest, only with AI_OVERNIGHT_ENABLED as well as the
 *      assistant's own switch: sent to Anthropic's batch service (half the price, answered within a
 *      day) and collected the next night.
 *
 * Nothing here trains a model. Each step's failure leaves the others running.
 */

const BUDGET_MS = 40_000;
const MAX_REVIEWS_A_NIGHT = 40;

type Admin = ReturnType<typeof pendingAdmin>;

/** Runs in groups until the deadline; returns how many items were finished, in order. */
async function inBatches<T>(items: T[], size: number, deadline: number, run: (item: T) => Promise<void>): Promise<number> {
  for (let i = 0; i < items.length; i += size) {
    if (Date.now() > deadline) return i;
    await Promise.all(items.slice(i, i + size).map(run));
  }
  return items.length;
}

async function refreshFlags(admin: Admin, deadline: number): Promise<{ patients: number; done: number }> {
  const until = new Date().toISOString();
  const since = await admin.rpc("intelligence_since", { _job: "flags" });
  if (since.error) throw new Error("flags: could not read progress");
  const news = await admin.rpc("patients_with_news", { _since: since.data, _until: until });
  if (news.error) throw new Error("flags: could not list patients");
  const rows = news.data ?? [];
  const done = await inBatches(rows, 8, deadline, async ({ patient_id: patientId }) => {
    const trends = await getPatientTrends(patientId, admin as unknown as Parameters<typeof getPatientTrends>[1]);
    const flags = trends.flatMap((t) => t.flags.map((f) => ({ marker_id: t.markerId, rule: f.kind, text: `${t.name}: ${f.text}` })));
    const saved = await admin.rpc("save_rule_flags", { _patient: patientId, _flags: flags });
    if (saved.error) throw new Error("flags: could not save");
  });
  // Patients come oldest news first, so the window moves on to the last one finished; a long first
  // run carries on the next night where it stopped.
  const reached = done === rows.length ? until : done > 0 ? rows[done - 1]!.latest_at : null;
  if (reached) await admin.rpc("intelligence_done", { _job: "flags", _until: reached });
  return { patients: rows.length, done };
}

const digestSchema = z.object({ items: z.array(z.object({ theme: z.string(), detail: z.string(), how_often: z.string() })) });

const DIGEST_RULES = `You write a weekly digest for the doctors of what the clinical team's signed notes from the last seven days are about, so patterns across patients are noticed. Give up to 10 themes, most common first: recurring symptoms or complaints, treatments and supplements being started or changed, tests being ordered, questions patients keep asking, and anything unusual worth the doctors' attention. For each theme: a short title, two or three sentences, and how often it came up (such as "in about 6 of 40 notes"). Never name or describe an individual patient, and never quote a note in a way that could identify someone. Details in square brackets are placeholders for removed personal details.`;

/** Collects yesterday's batches: saves the reviews (each with a flag on the record) and the digest. */
async function collectBatches(admin: Admin, deadline: number): Promise<{ reviews: number; digests: number }> {
  const open = await admin.rpc("open_ai_batches");
  if (open.error) throw new Error("batches: could not list");
  let reviews = 0;
  let digests = 0;
  const client = claude();
  for (const batch of open.data ?? []) {
    if (Date.now() > deadline) break;
    const status = await client.beta.messages.batches.retrieve(batch.batch_id);
    if (status.processing_status !== "ended") continue;
    // Each request went with a random token, never the patient's id; the token says whose it was.
    const context = (batch.context ?? {}) as Record<string, { patient: string; sources: [string, RecordSource][] }>;
    for await (const result of await client.beta.messages.batches.results(batch.batch_id)) {
      if (result.result.type !== "succeeded") continue;
      const text = result.result.message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        continue;
      }
      if (batch.kind === "review") {
        const parsed = reviewSchema.safeParse(json);
        const sent = context[result.custom_id];
        if (!parsed.success || !sent || !z.uuid().safeParse(sent.patient).success) continue;
        const patientId = sent.patient;
        const items = finishItems(parsed.data, new Map(sent.sources));
        const saved = await admin.rpc("save_overnight_review", { _patient: patientId, _model: batch.model, _items: items });
        if (!saved.error) reviews += 1;
      } else if (batch.week_start) {
        const parsed = digestSchema.safeParse(json);
        if (!parsed.success) continue;
        const items = parsed.data.items.slice(0, 10).map((i) => ({ theme: i.theme.trim().slice(0, 200), detail: i.detail.trim().slice(0, 1500), how_often: i.how_often.trim().slice(0, 100) }));
        const saved = await admin.rpc("save_note_digest", { _week: batch.week_start, _notes: batch.notes_read ?? 0, _model: batch.model, _items: items });
        if (!saved.error) digests += 1;
      }
    }
    await admin.rpc("close_ai_batch", { _batch: batch.batch_id });
    // Nothing is left at Anthropic once the answers are saved.
    await client.beta.messages.batches.delete(batch.batch_id).catch(() => console.error("Could not delete a collected batch."));
  }
  return { reviews, digests };
}

/** The signed notes of one week, each with its patient's details taken out, for the digest. */
async function notesForDigest(admin: Admin, weekStart: string): Promise<{ text: string; count: number }> {
  const since = `${weekStart}T00:00:00Z`;
  const before = `${addDays(weekStart, 7)}T00:00:00Z`;
  const { data } = await admin
    .from("clinical_notes")
    .select("title, body, patient:patient_profiles(first_name, last_name, date_of_birth, clinic_ref, contact_email, contact_phone, address_line1, address_line2, city, postcode)")
    .eq("status", "signed")
    .is("archived_at", null)
    .gte("signed_at", since)
    .lt("signed_at", before)
    .limit(400);
  const parts: string[] = [];
  let used = 0;
  for (const note of data ?? []) {
    const p = note.patient as {
      first_name: string; last_name: string; date_of_birth: string; clinic_ref: string; contact_email: string | null; contact_phone: string | null;
      address_line1: string | null; address_line2: string | null; city: string | null; postcode: string | null;
    } | null;
    if (!p) continue;
    const details = { lastName: p.last_name, dateOfBirth: p.date_of_birth, clinicRef: p.clinic_ref, email: p.contact_email, phone: p.contact_phone, addressLine1: p.address_line1, addressLine2: p.address_line2, city: p.city, postcode: p.postcode };
    const first = firstNamePattern(p.first_name);
    const clean = (t: string) => {
      const out = redactNote(t, details);
      return first ? out.replace(first, "[first name]") : out;
    };
    const piece = `<note>\n${clean(note.title)}\n${clean(note.body).slice(0, 4000)}\n</note>`;
    if (used + piece.length > 150_000) break;
    used += piece.length;
    parts.push(piece);
  }
  return { text: parts.join("\n\n"), count: parts.length };
}

/** Sends tonight's batch: reviews of patients with something new, and on Mondays the digest. */
async function submitBatch(admin: Admin, deadline: number): Promise<{ reviews: number; digest: boolean }> {
  const until = new Date().toISOString();
  const since = await admin.rpc("intelligence_since", { _job: "reviews" });
  if (since.error) throw new Error("reviews: could not read progress");
  // The first night looks back a week, not at the whole history.
  const from = since.data && Date.parse(since.data) > 0 ? since.data : new Date(Date.now() - 7 * 86_400_000).toISOString();
  const news = await admin.rpc("patients_with_news", { _since: from, _until: until });
  if (news.error) throw new Error("reviews: could not list patients");
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const recent = await admin.from("record_reviews").select("patient_id").gte("created_at", week);
  const reviewedLately = new Set((recent.data ?? []).map((r) => r.patient_id));
  const rows = news.data ?? [];
  // Patients come oldest news first. Tonight takes up to 40 of those not reviewed in the last week;
  // the window moves on only past them, so the rest wait for tomorrow night.
  const due = rows.filter((r) => !reviewedLately.has(r.patient_id));
  const tonight = due.slice(0, MAX_REVIEWS_A_NIGHT);
  const ids = tonight.map((r) => r.patient_id);

  const schema = z.toJSONSchema(reviewSchema) as Record<string, unknown>;
  type Request = Parameters<ReturnType<typeof claude>["beta"]["messages"]["batches"]["create"]>[0]["requests"][number];
  const requests: Request[] = [];
  const context: Record<string, { patient: string; sources: [string, RecordSource][] }> = {};
  const built = await inBatches(ids, 5, deadline, async (patientId) => {
    const review = await buildReview(patientId, admin);
    if (!review) return;
    const token = randomUUID().replace(/-/g, "");
    context[token] = { patient: patientId, sources: [...review.sources] };
    requests.push({
      custom_id: token,
      params: {
        model: AI_MODEL,
        max_tokens: 12000,
        system: review.system,
        output_config: { effort: "high", format: { type: "json_schema", schema } },
        messages: [{ role: "user", content: review.user }],
      },
    });
  });

  // The digest, once a week, for the last full week (Monday to Sunday). Tried every night until it
  // has gone, so a failed Monday is made up on Tuesday.
  let digest: { week: string; count: number } | null = null;
  const today = londonDate();
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  {
    const weekStart = addDays(today, -weekday - 7);
    const [done, pending] = await Promise.all([
      admin.from("note_digests").select("id").eq("week_start", weekStart).maybeSingle(),
      admin.rpc("open_ai_batches"),
    ]);
    const alreadySent = (pending.data ?? []).some((b) => b.kind === "digest" && b.week_start === weekStart);
    if (!done.data && !alreadySent) {
      const notes = await notesForDigest(admin, weekStart);
      if (notes.count >= 5) {
        digest = { week: weekStart, count: notes.count };
        requests.push({
          custom_id: "digest",
          params: {
            model: AI_MODEL,
            max_tokens: 8000,
            system: `${HOUSE_RULES}\n\n${DIGEST_RULES}`,
            output_config: { effort: "medium", format: { type: "json_schema", schema: z.toJSONSchema(digestSchema) as Record<string, unknown> } },
            messages: [{ role: "user", content: `The signed notes from the week starting ${weekStart}:\n\n${notes.text}\n\nWrite the digest.` }],
          },
        });
      }
    }
  }

  const reviewRequests = requests.filter((r) => r.custom_id !== "digest");
  if (reviewRequests.length > 0) {
    const batch = await claude().beta.messages.batches.create({ requests: reviewRequests });
    const logged = await admin.rpc("save_ai_batch", { _batch: batch.id, _kind: "review", _model: AI_MODEL, _week: null, _notes: null, _context: context });
    if (logged.error) {
      // Not in the log means not sent: stop it at Anthropic and try again tomorrow.
      await claude().beta.messages.batches.cancel(batch.id).catch(() => undefined);
      throw new Error("reviews: could not log the batch");
    }
  }
  const digestRequest = requests.find((r) => r.custom_id === "digest");
  if (digestRequest && digest) {
    const batch = await claude().beta.messages.batches.create({ requests: [digestRequest] });
    const logged = await admin.rpc("save_ai_batch", { _batch: batch.id, _kind: "digest", _model: AI_MODEL, _week: digest.week, _notes: digest.count, _context: {} });
    if (logged.error) {
      await claude().beta.messages.batches.cancel(batch.id).catch(() => undefined);
      throw new Error("digest: could not log the batch");
    }
  }
  const finishedAll = built === ids.length && due.length <= MAX_REVIEWS_A_NIGHT;
  const reached = finishedAll ? until : built > 0 ? tonight[built - 1]!.latest_at : null;
  if (reached) await admin.rpc("intelligence_done", { _job: "reviews", _until: reached });
  return { reviews: reviewRequests.length, digest: Boolean(digestRequest) };
}

/** `start` is when the cron request began, so the whole run stays inside the minute Vercel allows. */
export async function runNightly(start = Date.now()): Promise<Record<string, unknown>> {
  const deadline = start + BUDGET_MS;
  const admin = pendingAdmin(createAdminClient());
  const out: Record<string, unknown> = {};
  const step = async (name: string, run: () => Promise<unknown>) => {
    try {
      out[name] = await run();
    } catch {
      console.error(`Nightly ${name} failed.`);
      out[name] = "failed";
    }
  };
  // Flags get at most 25 seconds, so the overnight batch always has time to go.
  await step("flags", () => refreshFlags(admin, Math.min(deadline, start + 25_000)));
  await step("research", async () => (await admin.rpc("take_research_snapshot")).data ?? 0);
  if (isOvernightOn()) {
    await step("collected", () => collectBatches(admin, Math.min(deadline, start + 35_000)));
    await step("sent", () => submitBatch(admin, deadline));
  }
  return out;
}
