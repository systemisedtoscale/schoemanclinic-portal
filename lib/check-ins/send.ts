import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { CHECK_IN_PREVIEW, CHECK_IN_SUBJECT } from "@/lib/check-ins/constants";
import { patientMessageEmail } from "@/lib/email/templates/app";
import { getSiteUrl } from "@/lib/env";
import { notifyPatient } from "@/lib/notify/patient";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PendingDatabase } from "@/lib/supabase/pending";

/**
 * Daily: sends the check-ins clinicians wrote for today. The clinician's own words go by email; the WhatsApp
 * beside it says only that they are checking in. Each is claimed first, one at a time, so a run cut short
 * never sends one twice and leaves the rest for tomorrow. When the email does not go, its author is told.
 */
export async function sendCheckIns(budgetMs: number): Promise<{ sent: number; notSent: number }> {
  const admin = createAdminClient();
  const pending = admin as unknown as SupabaseClient<PendingDatabase>;
  const siteUrl = getSiteUrl();
  const until = Date.now() + budgetMs;
  const totals = { sent: 0, notSent: 0 };
  while (Date.now() < until) {
    const claimed = await pending.rpc("claim_check_ins", { _limit: 1 });
    if (claimed.error) throw new Error("Could not read the check-ins due.");
    const due = claimed.data[0];
    if (!due) break;
    const [patient, author] = await Promise.all([
      admin.from("patient_profiles").select("first_name").eq("id", due.patient_id).maybeSingle(),
      admin.from("profiles").select("full_name").eq("id", due.written_by).maybeSingle(),
    ]);
    const firstName = patient.data?.first_name ?? "";
    const from = author.data?.full_name;
    const delivery = await notifyPatient(due.patient_id, {
      topic: "messages",
      email: patientMessageEmail({ siteUrl, subject: CHECK_IN_SUBJECT, preview: CHECK_IN_PREVIEW, body: from ? `${due.body}\n\n${from}` : due.body }),
      whatsapp: `Hello ${firstName}, your clinician at The Schoeman Clinic is checking in to see how you are getting on. Please reply here or to our email, and the team will pass it on. For anything urgent, please call the clinic, or 999 in an emergency.`,
    });
    const sent = delivery.email === "sent";
    const finished = await pending.rpc("finish_check_in", { _check_in: due.id, _sent: sent });
    if (finished.error) console.error("A check-in's outcome was not recorded.");
    if (sent) totals.sent += 1;
    else {
      totals.notSent += 1;
      await admin.from("notifications").insert({
        user_id: due.written_by,
        topic: "messages",
        title: "A check-in could not be emailed",
        body: "The patient may have no email address, or have turned emails off. Please contact them another way.",
        link: `/clinic/patients/${due.patient_id}?tab=notes#check-ins`,
      });
    }
  }
  return totals;
}
