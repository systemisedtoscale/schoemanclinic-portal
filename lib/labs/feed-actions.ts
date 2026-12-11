"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { getMyStaffId } from "@/lib/data/patient-record";
import { collectTdlResults, isTdlFeedConfigured } from "@/lib/labs/tdl-feed";
import { pendingClient } from "@/lib/supabase/pending";

export type FeedFormState = { error?: string; saved?: string };

const GENERIC_FAILURE = "We could not do that. Please try again.";
const TRY_LATER = "Too many attempts. Please wait a few minutes and try again.";

function friendly(error: { code?: string; message: string }): string {
  return ["42501", "22023", "23505"].includes(error.code ?? "") ? error.message : GENERIC_FAILURE;
}

async function requirePa() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.includes("pa")) return null;
  return user;
}

async function requirePaOrDoctor() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((role) => role === "pa" || role === "doctor")) return null;
  return user;
}

/** A PA files a waiting TDL message under a patient. It goes to a doctor's review. */
export async function matchFeedMessage(_state: FeedFormState, formData: FormData): Promise<FeedFormState> {
  const user = await requirePa();
  if (!user) return { error: "Only a PA can match lab results." };
  const parsed = z.object({ messageId: z.uuid(), patientId: z.uuid("Choose a patient.") }).safeParse({ messageId: formData.get("messageId"), patientId: formData.get("patientId") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("results-entry", user.id))) return { error: TRY_LATER };
  const supabase = await pendingClient();
  const { error } = await supabase.rpc("match_lab_feed", { _message: parsed.data.messageId, _patient: parsed.data.patientId });
  if (error) return { error: friendly(error) };
  revalidatePath("/clinic/results");
  return { saved: "Filed under the patient, waiting for a doctor's review." };
}

/** A PA turns a waiting TDL message away, saying why. The lab's personal details are cleared. */
export async function rejectFeedMessage(_state: FeedFormState, formData: FormData): Promise<FeedFormState> {
  const user = await requirePa();
  if (!user) return { error: "Only a PA can turn lab results away." };
  const parsed = z
    .object({ messageId: z.uuid(), reason: z.string().trim().min(1, "Say why it is turned away.").max(500, "Use 500 characters or fewer.") })
    .safeParse({ messageId: formData.get("messageId"), reason: formData.get("reason") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("results-entry", user.id))) return { error: TRY_LATER };
  const supabase = await pendingClient();
  const { error } = await supabase.rpc("reject_lab_feed", { _message: parsed.data.messageId, _reason: parsed.data.reason });
  if (error) return { error: friendly(error) };
  revalidatePath("/clinic/results");
  return { saved: "Turned away." };
}

/** Which clinic marker one of TDL's codes is, for every report that arrives after this. */
export async function mapLabCode(_state: FeedFormState, formData: FormData): Promise<FeedFormState> {
  const user = await requirePaOrDoctor();
  if (!user) return { error: "Only a PA or a doctor can map a lab code." };
  const parsed = z
    .object({ code: z.string().regex(/^[A-Za-z0-9/_.-]{1,20}$/), markerId: z.uuid("Choose a marker."), reportId: z.uuid().optional() })
    .safeParse({ code: formData.get("code"), markerId: formData.get("markerId"), reportId: formData.get("reportId") ?? undefined });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("results-entry", user.id))) return { error: TRY_LATER };
  const staffId = await getMyStaffId(user.id);
  if (!staffId) return { error: GENERIC_FAILURE };
  const supabase = await pendingClient();
  const { error } = await supabase.from("marker_lab_codes").insert({ provider: "tdl", code: parsed.data.code, marker_id: parsed.data.markerId, created_by: staffId });
  if (error) return { error: error.code === "23505" ? "That code is already mapped." : friendly(error) };
  if (parsed.data.reportId) revalidatePath(`/clinic/results/${parsed.data.reportId}`);
  return { saved: "Mapped. Results with this code arrive as that marker from now on." };
}

/** Reads TDL's waiting files now, rather than at the next 9am or 6pm run. */
export async function checkTdlNow(previous: FeedFormState): Promise<FeedFormState> {
  void previous;
  const user = await requirePaOrDoctor();
  if (!user) return { error: "Only a PA or a doctor can check for results." };
  if (!isTdlFeedConfigured()) return { error: "The TDL results feed is not connected yet." };
  if (!(await allowAuthAttempt("results-entry", user.id))) return { error: TRY_LATER };
  const run = await collectTdlResults(25_000);
  revalidatePath("/clinic/results");
  if (run.read === 0 && run.unreadable === 0) return { saved: "Nothing new from TDL." };
  const words = [
    run.imported ? `${run.imported} filed for review` : null,
    run.waiting ? `${run.waiting} waiting for a match` : null,
    run.duplicates ? `${run.duplicates} already filed` : null,
    run.unreadable ? `${run.unreadable} could not be read (left with TDL)` : null,
  ].filter(Boolean);
  return { saved: `${words.join(", ")}.` };
}
