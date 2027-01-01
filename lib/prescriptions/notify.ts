import "server-only";

import { sendEmail } from "@/lib/email/send";
import { repeatPaidAlertEmail, repeatReceivedEmail, repeatRefundedEmail } from "@/lib/email/templates/app";
import { getSiteUrl } from "@/lib/env";
import { formatMoney, londonDate } from "@/lib/format";
import { notifyPatient, type Delivery } from "@/lib/notify/patient";
import { PRESCRIPTIONS_ALERT_TO_DEFAULT } from "@/lib/prescriptions/constants";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Who hears about these patients' prescriptions, and about how many of them: admins and PAs about all,
 * and each doctor about the patients whose care team they are on today. Active accounts only. Throws when it
 * cannot be read, so that nobody is taken for no one to tell.
 */
export async function prescriptionTeam(admin: ReturnType<typeof createAdminClient>, patientIds: string[]): Promise<Map<string, number>> {
  const today = londonDate();
  const [roles, team] = await Promise.all([
    admin.from("user_roles").select("user_id, profile:profiles!user_roles_user_id_fkey!inner(status)").in("role", ["admin", "pa"]),
    admin
      .from("care_team")
      .select("patient_id, since, until, staff:staff_profiles!inner(user_id, clinical_role, active, archived_at, profile:profiles(status))")
      .in("patient_id", patientIds)
      .lte("since", today),
  ]);
  if (roles.error || team.error) throw new Error("Could not read who to tell about prescriptions.");
  const theirs = new Map<string, Set<string>>();
  for (const row of team.data) {
    if ((row.until === null || row.until > today) && row.staff?.clinical_role === "doctor" && row.staff.active && !row.staff.archived_at && row.staff.profile?.status === "active") {
      theirs.set(row.staff.user_id, (theirs.get(row.staff.user_id) ?? new Set<string>()).add(row.patient_id));
    }
  }
  const recipients = new Map([...theirs].map(([userId, patients]) => [userId, patients.size]));
  for (const row of roles.data) if (row.profile?.status === "active") recipients.set(row.user_id, new Set(patientIds).size);
  return recipients;
}

/**
 * A repeat request needs the team (knowledge base question 13): when Stripe confirms the fee, or
 * when it is made and online payment is not switched on. Admins, PAs and the patient's doctors are
 * told in Clinic Hub and the clinic inbox gets an email; after a payment the patient also gets a
 * receipt. Only links: never a name in an email, never a medicine. Never throws, so a failed
 * message cannot undo what it reports.
 */
export async function announceRequest(requestId: string, { paid }: { paid: boolean }): Promise<void> {
  try {
    const admin = createAdminClient();
    const siteUrl = getSiteUrl();
    const request = await admin.from("repeat_requests").select("id, patient_id").eq("id", requestId).maybeSingle();
    if (request.error || !request.data) return;
    const patientId = request.data.patient_id;

    // The inbox email and the patient's receipt still go when the team cannot be read.
    const recipients = await prescriptionTeam(admin, [patientId]).catch(() => {
      console.error("Repeat prescription notice not sent: the team could not be read.");
      return new Map<string, number>();
    });
    const link = `/clinic/prescriptions/${requestId}`;
    if (recipients.size > 0) {
      await admin.from("notifications").insert(
        [...recipients.keys()].map((userId) => ({
          user_id: userId,
          topic: "payments" as const,
          title: paid ? "Repeat prescription paid" : "New repeat prescription request",
          body: paid ? "A patient has paid for a repeat prescription request." : "A patient has requested a repeat. Online payment is not switched on, so check the fee.",
          link,
        })),
      );
    }

    try {
      await sendEmail({
        to: process.env.PRESCRIPTIONS_ALERT_TO || PRESCRIPTIONS_ALERT_TO_DEFAULT,
        ...repeatPaidAlertEmail({ siteUrl, requestUrl: `${siteUrl}${link}`, paid }),
      });
    } catch {
      console.error("Repeat prescription alert not emailed.");
    }

    if (!paid) return;
    const patient = await admin.from("patient_profiles").select("first_name").eq("id", patientId).maybeSingle();
    const portalLink = `/portal/prescriptions/${requestId}`;
    await notifyPatient(patientId, {
      topic: "payments",
      notice: { title: "Repeat request received", body: "Your request and payment have reached the clinic.", link: portalLink },
      email: repeatReceivedEmail({ siteUrl, firstName: patient.data?.first_name, portalUrl: `${siteUrl}${portalLink}` }),
      whatsapp: `Hello ${patient.data?.first_name ?? ""}, we have received your repeat prescription request and payment. You can follow it in your portal.`,
    });
  } catch {
    console.error("Repeat prescription payment recorded, but the team or patient could not be told.");
  }
}

/** The patient is told the fee of their repeat prescription request was refunded. Never throws. */
export async function announceRepeatRefunded(requestId: string): Promise<Delivery | null> {
  try {
    const admin = createAdminClient();
    const request = await admin
      .from("repeat_requests")
      .select("id, patient_id, refund_pence, patient:patient_profiles!repeat_requests_patient_id_fkey(first_name)")
      .eq("id", requestId)
      .maybeSingle();
    if (request.error || !request.data || request.data.refund_pence === null) return null;
    const siteUrl = getSiteUrl();
    const amount = formatMoney(request.data.refund_pence);
    const firstName = request.data.patient?.first_name;
    return await notifyPatient(request.data.patient_id, {
      topic: "payments",
      notice: { title: "Your repeat prescription fee has been refunded", body: `${amount} is on its way back to your card.`, link: `/portal/prescriptions/${requestId}` },
      email: repeatRefundedEmail({ siteUrl, firstName, amount }),
      whatsapp: `Hello ${firstName ?? ""}, we have refunded ${amount}, the fee for your repeat prescription request. Your bank decides when it shows on your statement, usually within 10 working days.`,
    });
  } catch {
    console.error("Could not tell the patient about the refund of the repeat fee.");
    return null;
  }
}
