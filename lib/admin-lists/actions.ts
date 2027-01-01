"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { COMMENT_MAX, LIST_KEEPERS, OUTCOMES, PRIORITIES, REASON_MAX, RESPONSES, WANTS } from "@/lib/admin-lists/constants";
import { getCurrentUser } from "@/lib/auth/session";
import { FORMATS } from "@/lib/booking/formats";
import { isDay, londonInstant, todayInLondon } from "@/lib/calendar/time";
import { pendingClient, type PendingDatabase } from "@/lib/supabase/pending";

export type ListFormState = { error?: string; saved?: string };

const GENERIC = "That could not be saved. Please try again.";
const REFUSED = "Only PAs and admins keep these lists.";
const PAGE = "/clinic/admin-lists";

/** PAs and admins. Row-level security and the database functions check it again. */
async function mayKeep(): Promise<boolean> {
  const user = await getCurrentUser();
  return Boolean(user && !user.isSuspended && user.roles.some((role) => LIST_KEEPERS.some((keeper) => keeper === role)));
}

/** An empty field is null. */
const empty = (value: unknown) => (value === "" || value === undefined ? null : value);
const comment = z.preprocess(empty, z.string().trim().max(COMMENT_MAX, `Keep the comment to ${COMMENT_MAX} characters or fewer.`).nullable()).transform((v) => v || null);
const pastDay = z.preprocess(
  empty,
  z
    .string()
    .refine(isDay, "Give a full date.")
    .refine((day) => day <= todayInLondon(), "That date is in the future.")
    .nullable(),
);

const details = z.object({
  clinicianId: z.preprocess(empty, z.uuid().nullable()),
  format: z.preprocess(empty, z.enum(FORMATS).nullable()),
  wants: z.enum(WANTS),
  priority: z.enum(PRIORITIES),
  durationMin: z.preprocess(empty, z.coerce.number().int().min(5, "Give a length of 5 minutes or more.").max(480, "Give a length of 480 minutes or fewer.").nullable()),
  comment,
});

function detailColumns(d: z.infer<typeof details>) {
  return { clinician_id: d.clinicianId, format: d.format, wants: d.wants, priority: d.priority, duration_min: d.durationMin, comment: d.comment };
}

const firstIssue = (error: z.ZodError) => error.issues.find((issue) => issue.code !== "invalid_format" && issue.code !== "invalid_value")?.message ?? GENERIC;

/** Puts a patient on the waiting list, against the booking they have now if there is one. */
export async function addToWaitingList(_state: ListFormState, formData: FormData): Promise<ListFormState> {
  if (!(await mayKeep())) return { error: REFUSED };
  const parsed = details.extend({ patientId: z.uuid(), appointmentId: z.preprocess(empty, z.uuid().nullable()) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;
  if (d.wants !== "any" && !d.appointmentId) return { error: "Earlier or later needs a current appointment. Choose one, or choose any time." };
  const { error } = await (await pendingClient()).from("waiting_list").insert({ ...detailColumns(d), patient_id: d.patientId, appointment_id: d.appointmentId });
  if (error) {
    if (error.code === "23505") return { error: "They are already on the waiting list for this." };
    return { error: error.code === "42501" ? "They could not be added. The appointment may have been moved or cancelled." : GENERIC };
  }
  revalidatePath(PAGE);
  return { saved: "Added to the waiting list." };
}

type EntryChange = PendingDatabase["public"]["Tables"]["waiting_list"]["Update"];
/** Changes an open entry. A closed one is left as it is. */
async function changeEntry(id: string, change: EntryChange): Promise<ListFormState> {
  const { data, error } = await (await pendingClient()).from("waiting_list").update(change).eq("id", id).is("closed_at", null).select("id");
  if (error) return { error: GENERIC };
  if (!data.length) return { error: "This entry has already been closed. Refresh the page." };
  revalidatePath(PAGE);
  return { saved: "Saved." };
}

/** Changes an entry: what they want, when they were contacted, the time offered and the answer. */
export async function updateWaitingEntry(_state: ListFormState, formData: FormData): Promise<ListFormState> {
  if (!(await mayKeep())) return { error: REFUSED };
  const parsed = details
    .extend({
      id: z.uuid(),
      contactedOn: pastDay,
      offeredDay: z.preprocess(empty, z.string().refine(isDay, "Give a full date for the time offered.").nullable()),
      offeredTime: z.preprocess(empty, z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Give the time offered.").nullable()),
      offeredClinicianId: z.preprocess(empty, z.uuid().nullable()),
      response: z.preprocess(empty, z.enum(RESPONSES).nullable()),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;
  if ((d.offeredDay === null) !== (d.offeredTime === null)) return { error: "Give both the date and the time offered." };
  const offered = d.offeredDay && d.offeredTime ? londonInstant(d.offeredDay, d.offeredTime) : null;
  if (d.response && !offered) return { error: "Give the time offered before the answer." };
  return changeEntry(d.id, {
    ...detailColumns(d),
    contacted_on: d.contactedOn,
    offered_starts_at: offered,
    offered_clinician_id: offered ? d.offeredClinicianId : null,
    response: d.response,
  });
}

/** Records that a free time was offered today. The office contacts the patient; nothing is sent from here. */
export async function recordOffer(_state: ListFormState, formData: FormData): Promise<ListFormState> {
  if (!(await mayKeep())) return { error: REFUSED };
  const parsed = z.object({ id: z.uuid(), staffId: z.uuid(), startsAt: z.iso.datetime({ offset: true }) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: GENERIC };
  return changeEntry(parsed.data.id, {
    contacted_on: todayInLondon(),
    offered_starts_at: parsed.data.startsAt,
    offered_clinician_id: parsed.data.staffId,
    response: null,
  });
}

/** Takes someone off the list. The entry is closed and kept. */
export async function removeFromWaitingList(_state: ListFormState, formData: FormData): Promise<ListFormState> {
  if (!(await mayKeep())) return { error: REFUSED };
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: GENERIC };
  return changeEntry(id.data, { closed_at: new Date().toISOString(), closed_reason: "removed" });
}

/** What the office did about a moved or cancelled appointment. */
export async function updateAppointmentChange(_state: ListFormState, formData: FormData): Promise<ListFormState> {
  if (!(await mayKeep())) return { error: REFUSED };
  const parsed = z
    .object({
      id: z.uuid(),
      reason: z.preprocess(empty, z.string().trim().max(REASON_MAX, `Keep the reason to ${REASON_MAX} characters or fewer.`).nullable()).transform((v) => v || null),
      contactedOn: pastDay,
      comment,
      finished: z.preprocess((v) => v === "on", z.boolean()),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;
  const { data, error } = await (await pendingClient())
    .from("appointment_changes")
    .update({ reason: d.reason, contacted_on: d.contactedOn, comment: d.comment, archived_at: d.finished ? new Date().toISOString() : null })
    .eq("id", d.id)
    .select("id");
  if (error || !data.length) return { error: GENERIC };
  revalidatePath(PAGE);
  return { saved: "Saved." };
}

/** The first and second reminder, the answer, who looks after it, and a comment. */
export async function saveFollowUpReminder(_state: ListFormState, formData: FormData): Promise<ListFormState> {
  if (!(await mayKeep())) return { error: REFUSED };
  const parsed = z
    .object({
      appointmentId: z.uuid(),
      ownerId: z.preprocess(empty, z.uuid().nullable()),
      firstOn: pastDay,
      secondOn: pastDay,
      outcome: z.preprocess(empty, z.enum(OUTCOMES).nullable()),
      comment,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;
  const { error } = await (await pendingClient()).rpc("set_follow_up_reminder", {
    _appointment: d.appointmentId,
    _owner: d.ownerId,
    _first: d.firstOn,
    _second: d.secondOn,
    _outcome: d.outcome,
    _comment: d.comment,
  });
  if (error) return { error: ["42501", "22023"].includes(error.code) ? error.message : GENERIC };
  revalidatePath(PAGE);
  return { saved: "Saved." };
}
