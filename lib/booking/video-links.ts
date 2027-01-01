import "server-only";

import { afterVideoLinkMade, appointmentForCalendar, calendarEventFor, tellTeamOfBooking } from "@/lib/booking/follow-up";
import { addMeetToEvent, createEventWithMeet, googleSessionFor } from "@/lib/calendar/google";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

type GoogleSession = Awaited<ReturnType<typeof googleSessionFor>>;

/**
 * Makes the joining link for coming video appointments that have none, and sends it to the patient: every
 * morning, and when a clinician connects their Google Calendar. This is for bookings made before the
 * calendar was connected, or while Google was not answering. A clinician with no connection is passed
 * over: the team was told at booking, and the booking and "Before each visit" say there is no link.
 */
export async function makeMissingVideoLinks({ clinicianUserId, budgetMs }: { clinicianUserId?: string; budgetMs: number }): Promise<{ made: number; waiting: number }> {
  const deadline = Date.now() + budgetMs;
  const admin = createAdminClient();
  let query = pendingAdmin(admin)
    .from("appointments")
    .select("id, clinician:staff_profiles!inner(user_id)")
    .eq("source", "clinic_hub")
    .in("status", ["booked", "confirmed"])
    .gt("starts_at", new Date().toISOString())
    .is("video_link", null)
    .or("format.is.null,format.eq.video")
    .order("starts_at")
    .limit(500);
  if (clinicianUserId) query = query.eq("clinician.user_id", clinicianUserId);
  const rows = await query;
  if (rows.error) throw new Error("Could not list video appointments without a link.");

  const sessions = new Map<string, GoogleSession>();
  let made = 0;
  let waiting = 0;
  for (const row of rows.data) {
    if (Date.now() > deadline) break;
    const a = await appointmentForCalendar(admin, row.id);
    // Cancelled, moved into the past or given a link since the list was read.
    if (!a || !a.isVideo || a.video_link || !["booked", "confirmed"].includes(a.status) || Date.parse(a.starts_at) < Date.now()) continue;
    const userId = a.clinician?.user_id;
    if (!userId) continue;
    try {
      if (!sessions.has(userId)) sessions.set(userId, await googleSessionFor(userId).catch(() => null));
      const session = sessions.get(userId);
      if (!session) {
        waiting += 1;
        continue;
      }
      // The booking may already be in the calendar without a call; adding one there avoids a second event.
      const existing = a.external_id ? await addMeetToEvent(session, a.external_id) : null;
      const event = existing ?? (await createEventWithMeet(session, calendarEventFor(a)));
      if (event.id && event.id !== a.external_id) {
        const kept = await admin.rpc("set_appointment_calendar_event", { _appointment: a.id, _event: event.id });
        if (kept.error) console.error("Calendar event not kept for a video appointment.");
      }
      if (!event.meetLink) {
        waiting += 1;
        continue;
      }
      const saved = await pendingAdmin(admin).rpc("set_appointment_video_link", { _appointment: a.id, _link: event.meetLink });
      // Not saved: nothing is sent, and the next run finds the same call in the calendar.
      if (saved.error) throw new Error("Link not saved.");
      made += 1;
      if (!(await afterVideoLinkMade(a, event.meetLink))) {
        await tellTeamOfBooking(a.id, "Video link not delivered", "The joining link for a video appointment was made but did not reach the patient. Please send it to them.");
      }
    } catch {
      waiting += 1;
      console.error("Video link not made for an appointment.");
    }
  }
  return { made, waiting };
}
