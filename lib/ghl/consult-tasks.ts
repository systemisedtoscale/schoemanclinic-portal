import "server-only";

import { londonInstant } from "@/lib/calendar/time";
import { isGhlConfigured } from "@/lib/env";
import { addContactTask } from "@/lib/ghl/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";
import type { AdminTask } from "@/lib/notes/structure";

/**
 * The admin tasks from a signed consultation note, added to the patient's GoHighLevel contact so they
 * show on the admin dashboard and in the receptionist's list. Only the task, who it is for and when it
 * is due go: the doctor is told on the form that tasks carry no clinical detail. Called only after the
 * note was signed through the doctor's own session, so they could open this patient's record.
 * Returns how many were added, or null when GoHighLevel is not connected or the patient has no contact.
 */
export async function sendConsultTasks(patientId: string, tasks: AdminTask[]): Promise<number | null> {
  if (tasks.length === 0) return 0;
  if (!isGhlConfigured()) return null;
  const admin = pendingAdmin(createAdminClient());
  const { data } = await admin.rpc("ghl_admin_summary", { _patient: patientId });
  const contactId = (data as { contact_id?: string | null } | null)?.contact_id;
  if (!contactId) return null;
  let added = 0;
  for (const t of tasks) {
    try {
      // Due at 9am London time on the day.
      await addContactTask(contactId, { title: `${t.task} (${t.who})`, dueDate: londonInstant(t.due, "09:00") });
      added += 1;
    } catch {
      console.error("A consultation task could not be added to GoHighLevel.");
    }
  }
  return added;
}
