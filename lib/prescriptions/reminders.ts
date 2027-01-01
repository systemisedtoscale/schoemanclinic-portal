import "server-only";

import { runOutReminderEmail } from "@/lib/email/templates/app";
import { getSiteUrl } from "@/lib/env";
import { addDays, londonDate, londonDayStart } from "@/lib/format";
import { notifyPatient } from "@/lib/notify/patient";
import { RUN_OUT_WARNING_DAYS } from "@/lib/prescriptions/constants";
import { firstDoctorVisit, isCoveredByVisit } from "@/lib/prescriptions/cover";
import { prescriptionTeam } from "@/lib/prescriptions/notify";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Daily: tells each patient once, two weeks ahead, that a prescription will run out, unless a repeat for
 * it is already on its way. One message per patient, naming no medicine. Each medicine is remembered by
 * its run-out date, so a renewed supply is reminded about again next time.
 *
 * Weighed against the next visit to a doctor (clinic decision, January 2027): a patient seen on or before
 * every run-out date is told the doctor can review it then, not pressed for a repeat. For the others, the
 * team is told too, so a doctor can consider a bridging supply. Nothing is prescribed or requested here.
 */
export async function sendRunOutReminders(): Promise<{ patients: number; medicines: number; uncovered: number; teamNoticeFailed: boolean }> {
  const admin = createAdminClient();
  const today = londonDate();
  const horizon = addDays(today, RUN_OUT_WARNING_DAYS);

  // Active prescriptions of patients still with the clinic, read a page at a time.
  type Med = { id: string; patient_id: string; start_date: string; supply_days: number; run_out_reminded_for: string | null };
  const all: Med[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const page = await admin
      .from("medications")
      .select("id, patient_id, start_date, supply_days, run_out_reminded_for, patient:patient_profiles!medications_patient_id_fkey!inner(archived_at)")
      .eq("kind", "prescription")
      .eq("status", "active")
      .is("archived_at", null)
      .is("patient.archived_at", null)
      .order("id")
      .range(from, from + PAGE - 1);
    if (page.error) throw new Error("Could not read medicines.");
    all.push(...page.data);
    if (page.data.length < PAGE) break;
  }

  const due = all
    .map((m) => ({ ...m, runOut: addDays(m.start_date, m.supply_days) }))
    .filter((m) => m.runOut >= today && m.runOut <= horizon && m.run_out_reminded_for !== m.runOut);
  if (due.length === 0) return { patients: 0, medicines: 0, uncovered: 0, teamNoticeFailed: false };

  // A medicine already in an open request, made in the last six weeks, needs no reminder.
  const open = await admin
    .from("repeat_request_items")
    .select("medication_id, request:repeat_requests!inner(status, cancelled_at, created_at)")
    .in(
      "medication_id",
      due.map((m) => m.id),
    )
    .in("request.status", ["requested", "approved", "sent_to_pharmacy"])
    .is("request.cancelled_at", null)
    .gte("request.created_at", new Date(Date.now() - 42 * 86_400_000).toISOString());
  if (open.error) throw new Error("Could not read open requests.");
  const requested = new Set(open.data.map((row) => row.medication_id));

  const byPatient = new Map<string, typeof due>();
  for (const m of due) {
    if (requested.has(m.id)) continue;
    byPatient.set(m.patient_id, [...(byPatient.get(m.patient_id) ?? []), m]);
  }

  if (byPatient.size === 0) return { patients: 0, medicines: 0, uncovered: 0, teamNoticeFailed: false };

  const visits = await admin
    .from("appointments")
    .select("patient_id, starts_at, clinician:staff_profiles(clinical_role)")
    .in("patient_id", [...byPatient.keys()])
    .in("status", ["booked", "confirmed"])
    .gte("starts_at", new Date().toISOString())
    // No run-out date is later than the horizon, so a later visit covers none of them.
    .lt("starts_at", londonDayStart(addDays(horizon, 1)).toISOString())
    .order("starts_at");
  if (visits.error) throw new Error("Could not read appointments.");
  const covered = (patientId: string, list: typeof due) => {
    const visit = firstDoctorVisit(visits.data.filter((v) => v.patient_id === patientId).map((v) => ({ startsAt: v.starts_at, role: v.clinician?.clinical_role ?? null })));
    return list.every((m) => isCoveredByVisit(m.runOut, visit));
  };
  const uncovered = [...byPatient].filter(([patientId, list]) => !covered(patientId, list)).map(([patientId]) => patientId);
  // The team first: a run cut short then repeats a notice tomorrow instead of losing it.
  const teamNoticeFailed = uncovered.length > 0 && !(await tellTeam(admin, uncovered));

  const siteUrl = getSiteUrl();
  let medicines = 0;
  for (const [patientId, list] of byPatient) {
    const patient = await admin.from("patient_profiles").select("first_name").eq("id", patientId).maybeSingle();
    const link = "/portal/prescriptions";
    const firstName = patient.data?.first_name;
    const seenFirst = !uncovered.includes(patientId);
    await notifyPatient(patientId, {
      topic: "messages",
      notice: seenFirst
        ? { title: "A prescription runs out soon", body: "You have an appointment with a doctor before then.", link }
        : { title: "Time to request a repeat", body: "A prescription runs out within two weeks.", link },
      email: runOutReminderEmail({ siteUrl, firstName, portalUrl: `${siteUrl}${link}`, seenFirst }),
      whatsapp: seenFirst
        ? `Hello ${firstName ?? ""}, one of your prescriptions runs out within two weeks. You have an appointment with a doctor before then and can talk about your next supply at that visit. If your plans change, please contact the clinic.`
        : `Hello ${firstName ?? ""}, one of your prescriptions runs out within two weeks. Please request a repeat in your portal.`,
    });
    for (const m of list) {
      const marked = await admin.rpc("mark_run_out_reminded", { _medication: m.id, _run_out: m.runOut });
      if (!marked.error) medicines += 1;
    }
  }
  return { patients: byPatient.size, medicines, uncovered: uncovered.length, teamNoticeFailed };
}

/** One notice each, with how many of their patients and a link: no name and no medicine. False when it failed. */
async function tellTeam(admin: ReturnType<typeof createAdminClient>, patientIds: string[]): Promise<boolean> {
  try {
    const recipients = await prescriptionTeam(admin, patientIds);
    if (recipients.size === 0) throw new Error("No one to tell.");
    const inserted = await admin.from("notifications").insert(
      [...recipients].map(([userId, count]) => ({
        user_id: userId,
        topic: "messages" as const,
        title: "Prescription runs out before the next visit",
        body: `${count === 1 ? "A patient has" : `${count} patients have`} no visit with a doctor before a prescription runs out. A doctor may want to consider a bridging supply.`,
        link: "/clinic/prescriptions#running-out",
      })),
    );
    if (inserted.error) throw new Error("Notices not stored.");
    return true;
  } catch {
    // The patients are still told, and the list on the Prescriptions page shows them either way.
    console.error("Team not told about prescriptions running out before the next visit.");
    return false;
  }
}
