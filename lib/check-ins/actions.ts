"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { todayInLondon } from "@/lib/calendar/time";
import { CHECK_IN_MAX, CHECK_IN_WEEKS } from "@/lib/check-ins/constants";
import { addDays, formatDate } from "@/lib/format";
import { pendingClient } from "@/lib/supabase/pending";

export type CheckInState = { error?: string; saved?: string };

const GENERIC = "That could not be saved. Please try again.";
const REFUSED = "Only doctors, nurses and health coaches schedule check-ins.";

/** Doctors, nurses and health coaches. Row-level security checks it again. */
async function mayWrite(): Promise<boolean> {
  const user = await getCurrentUser();
  return Boolean(user && !user.isSuspended && user.roles.some((r) => r === "doctor" || r === "nurse" || r === "health_coach"));
}

const schema = z.object({
  patientId: z.uuid(),
  weeks: z.coerce.number().refine((w) => (CHECK_IN_WEEKS as readonly number[]).includes(w)),
  body: z.string().trim().min(1, "Write a message.").max(CHECK_IN_MAX, `Use ${CHECK_IN_MAX} characters or fewer.`),
});

/** Keeps a message to send to the patient some weeks from today. */
export async function scheduleCheckIn(_state: CheckInState, formData: FormData): Promise<CheckInState> {
  if (!(await mayWrite())) return { error: REFUSED };
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues.find((i) => i.path[0] === "body")?.message ?? GENERIC };
  const sendOn = addDays(todayInLondon(), parsed.data.weeks * 7);
  const { error } = await (await pendingClient()).from("patient_check_ins").insert({ patient_id: parsed.data.patientId, body: parsed.data.body, send_on: sendOn });
  if (error) return { error: GENERIC };
  revalidatePath(`/clinic/patients/${parsed.data.patientId}`);
  return { saved: `The check-in will be sent on ${formatDate(sendOn)}.` };
}

/** Stops a check-in that has not been sent. */
export async function cancelCheckIn(_state: CheckInState, formData: FormData): Promise<CheckInState> {
  if (!(await mayWrite())) return { error: REFUSED };
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: GENERIC };
  const { data, error } = await (await pendingClient()).from("patient_check_ins").update({ cancelled_at: new Date().toISOString() }).eq("id", id.data).is("cancelled_at", null).is("claimed_at", null).select("patient_id");
  if (error) return { error: GENERIC };
  if (!data[0]) return { error: "It has already been sent or cancelled. Refresh the page." };
  revalidatePath(`/clinic/patients/${data[0].patient_id}`);
  return { saved: "The check-in is cancelled." };
}
