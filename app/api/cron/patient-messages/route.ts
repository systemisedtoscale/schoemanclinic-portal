import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { sendAppointmentReminders } from "@/lib/booking/reminders";
import { makeMissingVideoLinks } from "@/lib/booking/video-links";
import { remindUncheckedOnlineBookings } from "@/lib/booking/unchecked";
import { sendCheckIns } from "@/lib/check-ins/send";
import { sendFeedbackSurveys } from "@/lib/feedback/send";
import { purgeLabFiles } from "@/lib/labs/retention";
import { chaseUnpaidOrders } from "@/lib/orders/chase";
import { sendRunOutReminders } from "@/lib/prescriptions/reminders";
import { syncWearables } from "@/lib/wearables/sync";
import { continueImport, mirrorRecent } from "@/lib/patient-messages/sync";
import { sendEnvironmentAlerts } from "@/lib/environment/alerts";
import { syncEnvironment, type TodayForecast } from "@/lib/environment/sync";
import { refreshRecentAdminNotes } from "@/lib/ghl/admin-note";
import { emailUnreadMentions } from "@/lib/messages/mention-emails";
import { collectTdlResults } from "@/lib/labs/tdl-feed";
import { sendWaitingTdlOrders } from "@/lib/labs/tdl-orders";

// A daily run can read many wearables; Vercel allows up to a minute on this plan.
export const maxDuration = 60;

function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Run daily by Vercel Cron (vercel.json), which sends "Bearer CRON_SECRET". Sends the day's patient
 * messages: reminders two weeks before a prescription runs out, and feedback surveys after
 * appointments. The same job also keeps lab files to their retention period (lib/labs/retention.ts) and reads
 * each patient's linked wearables (lib/wearables/sync.ts), reminds patients about blood test orders they have not paid
 * for and closes those left for 30 days (lib/orders/chase.ts), and reminds the team of online bookings nobody has checked
 * (lib/booking/unchecked.ts). It also sends the reminders before appointments and tells the team when bloods are
 * still missing (lib/booking/reminders.ts), and makes the joining link of any coming video appointment that has
 * none (lib/booking/video-links.ts), and sends the check-in messages clinicians wrote for today (lib/check-ins/send.ts),
 * and sends TDL any paid blood test order that has not reached them (lib/labs/tdl-orders.ts).
 * One job does all of it, to stay within the plan's number of cron jobs; a failure in one does not stop
 * the others. Without CRON_SECRET it does nothing.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return new NextResponse(null, { status: 404 });
  if (!sameValue(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return new NextResponse(null, { status: 401 });

  const [reminders, feedback, labs, wearables, orders, online, appointments, videoLinks, checkIns, tdlOrders, ghl] = await Promise.allSettled([
    sendRunOutReminders(),
    sendFeedbackSurveys(),
    purgeLabFiles(),
    syncWearables(),
    chaseUnpaidOrders(),
    remindUncheckedOnlineBookings(),
    sendAppointmentReminders(),
    makeMissingVideoLinks({ budgetMs: 15_000 }),
    sendCheckIns(20_000),
    sendWaitingTdlOrders(22_000),
    // The day's catch-up; the full history import goes a step further once everything else is done.
    mirrorRecent({ scan: 100, budgetMs: 20_000 }),
  ]);
  // Results TDL has left in the Azure container overnight (also collected at 6pm, and on demand).
  const tdlResults = await collectTdlResults(8_000).catch(() => null);
  const imported = await continueImport(12_000).catch(() => 0);
  // Yesterday's air quality, pollen, UV and temperature for consenting patients' areas.
  const forecasts: TodayForecast[] = [];
  const environment = await syncEnvironment(10_000, forecasts).catch(() => 0);
  // Patients who agreed to environmental data hear when the air or pollen near them is high today.
  const environmentAlerts = forecasts.length ? await sendEnvironmentAlerts(forecasts).catch(() => 0) : 0;
  // GoHighLevel admin notes for the AI receptionist: patients whose appointment just passed or whose orders changed.
  const adminNotes = await refreshRecentAdminNotes(8_000).catch(() => 0);
  // The morning email to team members with mentions they have not read: counts and conversation names only.
  const mentionEmails = await emailUnreadMentions().catch(() => {
    console.error("Mention email run failed.");
    return { emailed: 0, failed: -1 };
  });
  if (reminders.status === "rejected") console.error("Prescription reminder run failed.");
  if (feedback.status === "rejected") console.error("Feedback survey run failed.");
  if (labs.status === "rejected") console.error("Lab file retention run failed.");
  if (wearables.status === "rejected") console.error("Wearable sync run failed.");
  if (orders.status === "rejected") console.error("Unpaid order run failed.");
  if (online.status === "rejected") console.error("Online booking reminder run failed.");
  if (appointments.status === "rejected") console.error("Appointment reminder run failed.");
  if (videoLinks.status === "rejected") console.error("Video link run failed.");
  if (tdlOrders.status === "rejected") console.error("TDL order run failed.");
  if (checkIns.status === "rejected") console.error("Check-in run failed.");
  // A daily catch-up of GoHighLevel conversations, for a day nobody had Clinic Hub open.
  if (ghl.status === "rejected") console.error("GoHighLevel mirror run failed.");
  const body = {
    mentionEmails,
    reminders: reminders.status === "fulfilled" ? reminders.value : null,
    feedback: feedback.status === "fulfilled" ? feedback.value : null,
    labs: labs.status === "fulfilled" ? labs.value : null,
    wearables: wearables.status === "fulfilled" ? wearables.value : null,
    orders: orders.status === "fulfilled" ? orders.value : null,
    online: online.status === "fulfilled" ? online.value : null,
    appointments: appointments.status === "fulfilled" ? appointments.value : null,
    videoLinks: videoLinks.status === "fulfilled" ? videoLinks.value : null,
    checkIns: checkIns.status === "fulfilled" ? checkIns.value : null,
    tdlOrders: tdlOrders.status === "fulfilled" ? tdlOrders.value : null,
    ghlMessages: ghl.status === "fulfilled" ? ghl.value : null,
    ghlImported: imported,
    environmentAreas: environment,
    adminNotes,
    environmentAlerts,
    tdlResults,
  };
  const failed = reminders.status === "rejected" || (reminders.status === "fulfilled" && reminders.value.teamNoticeFailed) || feedback.status === "rejected" || labs.status === "rejected" || (labs.status === "fulfilled" && labs.value.failed > 0) || wearables.status === "rejected" || orders.status === "rejected" || online.status === "rejected" || appointments.status === "rejected" || (appointments.status === "fulfilled" && appointments.value.failed > 0) || videoLinks.status === "rejected" || checkIns.status === "rejected" || tdlOrders.status === "rejected" || ghl.status === "rejected";
  return NextResponse.json(body, { status: failed ? 500 : 200 });
}
