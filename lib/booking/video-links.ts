import "server-only";

import { afterVideoLinkMade, appointmentForCalendar, calendarEventFor, calendarEventKey, keepVideoEvent, markVideoLinkSent, tellTeamOfBooking, type CalendarAppointment } from "@/lib/booking/follow-up";
import { addMeetToEvent, createEventWithMeet, googleSessionFor } from "@/lib/calendar/google";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

type Admin = ReturnType<typeof createAdminClient>;
type GoogleSession = NonNullable<Awaited<ReturnType<typeof googleSessionFor>>>;

/** Bookings looked at in one run; the rest wait for the next, and are counted. */
const MOST = 200;
/** A booking is not started with less time than this left. Google is also cut off at the deadline itself. */
const TIME_FOR_ONE_MS = 6_000;

/**
 * Makes the joining link for coming video appointments that have none, and sends it to the patient: every
 * morning, and when a clinician connects their Google Calendar. This is for bookings made before the
 * calendar was connected, or while Google was not answering. It also sends a link that was made but never
 * sent. A clinician with no connection is passed over: the team was told at booking, and the booking and
 * "Before each visit" say there is no link. The database lists the bookings, and saves a link only while the
 * booking is as it was read (20270115120000_video_link_delivery.sql).
 *
 * Returns the links made, those sent, and the bookings still waiting, past the limit included.
 */
export async function makeMissingVideoLinks({ clinicianUserId, budgetMs }: { clinicianUserId?: string; budgetMs: number }): Promise<{ made: number; sent: number; left: number }> {
  const deadline = Date.now() + budgetMs;
  const admin = createAdminClient();
  const rows = await pendingAdmin(admin).rpc("video_links_waiting", { _clinician_user: clinicianUserId ?? null, _limit: MOST });
  if (rows.error) throw new Error("Could not list video appointments waiting for a link.");

  const sessions = new Map<string, GoogleSession>();
  // After one failure, a clinician's other bookings wait for the next run: the cause is nearly always theirs.
  const failed = new Set<string>();
  let made = 0;
  let sent = 0;
  let settled = 0;
  for (const row of rows.data) {
    if (deadline - Date.now() < TIME_FOR_ONE_MS) break;
    if (!row.has_link && (!row.connected || failed.has(row.clinician_user))) continue;
    try {
      const a = await appointmentForCalendar(admin, row.appointment_id);
      // Cancelled or started since the list was read: nothing is waiting any more.
      if (!a || !a.isVideo || !["booked", "confirmed"].includes(a.status) || Date.parse(a.starts_at) < Date.now()) {
        settled += 1;
        continue;
      }
      // Made by another run or request since the list was read, which also sends it.
      if (a.video_link && !row.has_link) {
        settled += 1;
        continue;
      }
      let link = a.video_link;
      if (link) {
        const taken = await pendingAdmin(admin).rpc("claim_video_link", { _appointment: a.id, _clinician: a.clinician_id ?? "", _starts_at: a.starts_at, _link: link });
        if (taken.error) throw new Error("Link not taken for sending.");
        if (!taken.data) continue;
      } else {
        // Moved to another clinician since the list was read: the move itself is making the link.
        if (a.clinician?.user_id !== row.clinician_user) continue;
        const session = sessions.get(row.clinician_user) ?? (await googleSessionFor(row.clinician_user));
        if (!session) continue;
        sessions.set(row.clinician_user, session);
        link = await makeLink(admin, { ...session, deadline }, a);
        if (!link) continue;
        made += 1;
      }
      await send(admin, a, link);
      sent += 1;
      settled += 1;
    } catch {
      failed.add(row.clinician_user);
      console.error("Video link not made or sent for an appointment.");
    }
  }
  return { made, sent, left: Math.max(0, Number(rows.data[0]?.total ?? 0) - settled) };
}

/** The link, once saved for the booking as it was read. Null when there is none to send from here. */
async function makeLink(admin: Admin, session: GoogleSession, a: CalendarAppointment): Promise<string | null> {
  const input = calendarEventFor(a);
  // The booking may already be in the calendar without a call; adding one there avoids a second event.
  const existing = a.external_id ? await addMeetToEvent(session, a.external_id, input) : null;
  const event = existing ?? (await createEventWithMeet(session, input, calendarEventKey(a)));
  // No call, and nothing new to keep: the account may not allow Google Meet.
  if (!event.meetLink && event.id === a.external_id) return null;
  const kept = await keepVideoEvent(admin, session, a, event);
  return kept.saved ? event.meetLink : null;
}

/** Sends the link, or tells the team it did not arrive. Either way it is dealt with, and not repeated daily. */
async function send(admin: Admin, a: CalendarAppointment, link: string): Promise<void> {
  if (!(await afterVideoLinkMade(a, link))) {
    await tellTeamOfBooking(a.id, "Video link not delivered", "The joining link for a video appointment was made but did not reach the patient. Please send it to them.");
  }
  await markVideoLinkSent(admin, a.id, link);
}
