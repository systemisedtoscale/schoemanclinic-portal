import "server-only";

import { addMeetToEvent, createEvent, createEventWithMeet, deleteEvent, googleSessionFor, GoogleRequestError, type EventInput, type MeetEvent } from "@/lib/calendar/google";
import { londonParts } from "@/lib/calendar/time";
import { isVideoAppointment } from "@/lib/booking/formats";
import { appointmentEmail, onlineBookingEmail, videoLinkEmail } from "@/lib/email/templates/app";
import { getSiteUrl } from "@/lib/env";
import { formatDayDate } from "@/lib/format";
import { notifyPatient, type Delivery } from "@/lib/notify/patient";
import { after } from "next/server";

import { refreshAdminNote } from "@/lib/ghl/admin-note";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

export type BookingChange = "booked" | "cancelled" | "moved";

/** Where a booking was before it moved: whose calendar held its event. */
export type PreviousPlace = { clinicianUserId: string | null; eventId: string | null };

/** One appointment with what its calendar event and its messages need. Null when it is not found. */
export async function appointmentForCalendar(admin: ReturnType<typeof createAdminClient>, appointmentId: string) {
  const { data } = await pendingAdmin(admin)
    .from("appointments")
    .select(
      "id, patient_id, clinician_id, starts_at, duration_min, type, status, external_id, source, booked_online, format, subtype, video_link, location:locations(name, kind, address), kindOfType:appointment_types(location_kind), clinician:staff_profiles(user_id, profile:profiles(full_name)), patient:patient_profiles(clinic_ref, first_name, user_id, booked_online_at)",
    )
    .eq("id", appointmentId)
    .maybeSingle();
  return data ? { ...data, isVideo: isVideoAppointment({ format: data.format, placeKind: data.location?.kind, typeKind: data.kindOfType?.location_kind }) } : null;
}

export type CalendarAppointment = NonNullable<Awaited<ReturnType<typeof appointmentForCalendar>>>;

/** The event for the clinician's calendar: the clinic reference only, never the patient's name. */
export function calendarEventFor(a: CalendarAppointment): EventInput {
  const isPhone = a.format === "phone";
  const start = londonParts(a.starts_at);
  const end = londonParts(new Date(Date.parse(a.starts_at) + a.duration_min * 60000).toISOString());
  return {
    title: `${a.type} · ${a.patient?.clinic_ref ?? "patient"}`,
    description: `Booked in Clinic Hub${isPhone ? " as a telephone appointment: call the patient on the number on their record" : ""}${a.subtype ? ` (${a.subtype.replace("_", " ").replace("combined", "functional medicine and hormones")})` : ""}. Open the patient from the Patient list.`,
    location: a.isVideo || isPhone ? "" : [a.location?.name, a.location?.address].filter(Boolean).join(", "),
    start: `${start.day}T${start.time}:00`,
    end: `${end.day}T${end.time}:00`,
  };
}

/** What a booking's calendar event is for: the same booking, clinician and time always give the same event. */
export function calendarEventKey(a: CalendarAppointment): string {
  return [a.id, a.clinician_id, new Date(a.starts_at).toISOString()].join("|");
}

/**
 * Saves a video appointment's event and link, if the booking is still as it was read. If not (moved, cancelled
 * or given a link while Google was answering), an event made here is removed again, unless another request
 * saved that same event, whose link is then returned with `saved` false. `changed`: the booking is another's
 * to finish.
 */
export async function keepVideoEvent(
  admin: ReturnType<typeof createAdminClient>,
  session: NonNullable<Awaited<ReturnType<typeof googleSessionFor>>>,
  a: CalendarAppointment,
  event: MeetEvent,
): Promise<{ saved: boolean; changed: boolean; link: string | null }> {
  if (!event.id || !a.clinician_id) throw new Error("No calendar event to save.");
  const saved = await pendingAdmin(admin).rpc("save_video_link", { _appointment: a.id, _clinician: a.clinician_id, _starts_at: a.starts_at, _event: event.id, _link: event.meetLink });
  // Nothing is removed on an error: the next run finds the same event again.
  if (saved.error) throw new Error("Video link not saved.");
  if (saved.data) return { saved: true, changed: false, link: event.meetLink };
  const now = await appointmentForCalendar(admin, a.id);
  if (now && now.external_id === event.id && calendarEventKey(now) === calendarEventKey(a) && now.status !== "cancelled") return { saved: false, changed: false, link: now.video_link };
  if (now && event.created) {
    try {
      // Past a job's deadline too: a stray event would be worse.
      await deleteEvent({ ...session, deadline: undefined }, event.id);
    } catch {
      console.error("Calendar event not removed for a booking that changed.");
    }
  }
  return { saved: false, changed: true, link: null };
}

/** A failure here only means the link may be sent once more. */
export async function markVideoLinkSent(admin: ReturnType<typeof createAdminClient>, appointmentId: string, link: string): Promise<void> {
  const marked = await pendingAdmin(admin).rpc("mark_video_link_sent", { _appointment: appointmentId, _link: link });
  if (marked.error) console.error("Video link not marked as sent.");
}

const whenOf = (startsAt: string) => `${formatDayDate(startsAt)} at ${londonParts(startsAt).time}`;

/**
 * A record made by an online booking, not yet set up with a portal account, is messaged through Resend
 * only and greeted without the typed name (S-160, S-161).
 */
const isUnchecked = (a: CalendarAppointment) => Boolean(a.patient?.booked_online_at) && !a.patient?.user_id;

/** Sends the patient a joining link made after the booking. True when a message reached them. */
export async function afterVideoLinkMade(a: CalendarAppointment, videoLink: string): Promise<boolean> {
  const unchecked = isUnchecked(a);
  const firstName = unchecked ? undefined : a.patient?.first_name;
  const when = whenOf(a.starts_at);
  const clinicianName = a.clinician?.profile?.full_name ?? "your clinician";
  const delivery = await notifyPatient(a.patient_id, {
    topic: "appointments",
    resendOnly: unchecked,
    alwaysEmail: unchecked,
    notice: a.patient?.user_id ? { title: "Your video call link is ready", body: `For your appointment on ${when}.`, link: "/portal/appointments" } : undefined,
    email: videoLinkEmail({ siteUrl: getSiteUrl(), firstName, when, clinicianName, videoLink, bookedOnline: unchecked }),
    whatsapp: `${firstName ? `Hello ${firstName}` : "Hello"}, here is the link for your video appointment with ${clinicianName} on ${when}: ${videoLink}. Please use it in place of any link sent before.`,
  });
  return patientWasTold(delivery);
}

/**
 * After a booking, a cancellation or a move: keep the clinicians' Google Calendars in step (an event
 * with the clinic reference only, never the patient's name) and tell the patient. Nothing here can
 * undo the change itself; failures are logged.
 */
export async function afterChange(appointmentId: string, change: BookingChange | boolean, previous?: PreviousPlace): Promise<Delivery | null> {
  const kind: BookingChange = change === true ? "cancelled" : change === false ? "booked" : change;
  try {
    const admin = createAdminClient();
    const a = await appointmentForCalendar(admin, appointmentId);
    if (!a) return null;
    const clinicianUser = a.clinician?.user_id;
    const clinicianName = a.clinician?.profile?.full_name ?? "your clinician";
    // A video appointment gets a Google Meet call with its calendar event.
    const { isVideo } = a;
    let videoLink: string | null = null;
    // Moved or cancelled again while Google was answering: that change makes the link and tells the team.
    let changedSince = false;

    if (a.source === "clinic_hub") {
      // The database cleared the old link with the move or cancellation itself. A moved booking leaves the old
      // clinician's calendar first. Its event is let go once it is gone, or when it is in someone else's
      // calendar. One still in this clinician's calendar is kept on the booking, to be put right later.
      let staleEvent: string | null = null;
      if (kind === "moved" && previous?.eventId) {
        let gone = false;
        try {
          const old = previous.clinicianUserId ? await googleSessionFor(previous.clinicianUserId) : null;
          if (old) {
            await deleteEvent(old, previous.eventId).catch((error) => {
              if (!(error instanceof GoogleRequestError && error.status === 404)) throw error;
            });
            gone = true;
          }
        } catch {
          console.error("Old calendar event not removed for a moved booking.");
        }
        if (gone || previous.clinicianUserId !== clinicianUser) {
          const cleared = await pendingAdmin(admin).rpc("clear_calendar_event", { _appointment: a.id, _event: previous.eventId });
          if (cleared.error) console.error("Old calendar event still named on a moved booking.");
        } else {
          staleEvent = previous.eventId;
        }
      }
      if (clinicianUser) {
        try {
          const session = await googleSessionFor(clinicianUser);
          if (session && kind !== "cancelled") {
            const input = calendarEventFor(a);
            if (isVideo) {
              const event = (staleEvent ? await addMeetToEvent(session, staleEvent, input) : null) ?? (await createEventWithMeet(session, input, calendarEventKey(a)));
              if (!event.meetLink) console.error("Video appointment booked without a Google Meet link.");
              const kept = await keepVideoEvent(admin, session, a, event);
              videoLink = kept.link;
              changedSince = kept.changed;
            } else {
              const id = await createEvent(session, input);
              if (id) await admin.rpc("set_appointment_calendar_event", { _appointment: a.id, _event: id });
            }
          } else if (session && kind === "cancelled" && a.external_id) {
            await deleteEvent(session, a.external_id);
          }
        } catch {
          console.error("Clinician calendar not updated for a booking.");
        }
      }
    }

    // No link could be made: the patient is told it will follow, and the team is told now. Clinic Hub tries
    // again each morning and when the clinician connects their calendar (lib/booking/video-links.ts).
    const linkToFollow = a.source === "clinic_hub" && isVideo && kind !== "cancelled" && !videoLink && !changedSince;
    if (linkToFollow) {
      await tellTeamOfBooking(a.id, "Video appointment without a link", "No joining link could be made for a video appointment. The clinician's Google Calendar may not be connected.");
    }
    const videoLine = videoLink ? ` It is a video call: join at the time from ${videoLink}.` : linkToFollow ? " It is a video call: we will send you the link before your appointment." : "";

    // The receptionist's note on the GoHighLevel contact shows the new next appointment.
    after(() => refreshAdminNote(a.patient_id));
    const siteUrl = getSiteUrl();
    const portalUrl = `${siteUrl}/portal/appointments`;
    const when = whenOf(a.starts_at);
    const first = a.patient?.first_name;
    const hello = first ? `Hello ${first}` : "Hello";

    // A link that reached nobody stays unsent, so the morning run sends it again or tells the team.
    const settle = async (delivery: Delivery) => {
      if (videoLink && patientWasTold(delivery)) await markVideoLinkSent(admin, a.id, videoLink);
      return delivery;
    };

    const unchecked = isUnchecked(a);
    if (kind === "booked" && a.booked_online && unchecked) {
      return await settle(await notifyPatient(a.patient_id, {
        topic: "appointments",
        resendOnly: true,
        alwaysEmail: true,
        email: onlineBookingEmail({ siteUrl, when, clinicianName, videoLink, linkToFollow }),
        whatsapp: `Hello, your appointment with ${clinicianName} is booked for ${when}.${videoLine} The clinic will be in touch before your appointment.`,
      }));
    }

    const titles: Record<BookingChange, string> = { booked: "Appointment booked", cancelled: "An appointment was cancelled", moved: "Appointment moved" };
    const bodies: Record<BookingChange, string> = {
      booked: `Your appointment on ${when} is booked.`,
      cancelled: `Your appointment on ${when} has been cancelled.`,
      moved: `Your appointment has moved to ${when}.`,
    };
    // Someone with no portal account yet gets no portal notice or link.
    const hasPortal = Boolean(a.patient?.user_id);
    return await settle(await notifyPatient(a.patient_id, {
      topic: "appointments",
      resendOnly: unchecked,
      // An online booking is made without signing in, so the patient is always emailed about it, whatever
      // their email choice, to see one they did not make (S-192).
      alwaysEmail: kind === "booked" && a.booked_online,
      notice: hasPortal ? { title: titles[kind], body: bodies[kind], link: "/portal/appointments" } : undefined,
      email: appointmentEmail({ siteUrl, firstName: first, when, clinicianName, cancelled: kind === "cancelled", moved: kind === "moved", portalUrl: hasPortal ? portalUrl : null, bookedOnline: kind === "booked" && a.booked_online, videoLink, linkToFollow }),
      whatsapp:
        kind === "cancelled"
          ? `${hello}, your appointment on ${when} has been cancelled. Please contact the clinic if you would like a new time.`
          : kind === "moved"
            ? `${hello}, your appointment has moved. It is now with ${clinicianName} on ${when}.${videoLine} Please contact the clinic if this time does not suit you.`
            : `${hello}, your appointment with ${clinicianName} is booked for ${when}.${videoLine} To change it, please contact the clinic at least 48 hours before.`,
    }));
  } catch {
    console.error("Booking follow-up not completed.");
    return null;
  }
}

/** Was the patient told by email or WhatsApp? */
export function patientWasTold(delivery: Delivery | null): boolean {
  return delivery?.email === "sent" || delivery?.whatsapp === "sent";
}

/**
 * After an online booking whose confirmation did not reach the patient, admins and PAs are told, with
 * a link and no name, so someone contacts the patient (S-192). The notice written by book_online is
 * made before any message is tried, so it cannot say this itself.
 */
export async function tellTeamPatientNotTold(appointmentId: string, delivery: Delivery | null): Promise<void> {
  await tellTeamOfBooking(appointmentId, "Online booking: patient not told", `The confirmation of an online booking did not reach the patient. ${deliveryLine(delivery)}`);
}

/** One notice to each admin and PA with a link to the booking: no name. Never throws. */
export async function tellTeamOfBooking(appointmentId: string, title: string, body: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: roles, error: readError } = await admin.from("user_roles").select("user_id, profile:profiles!user_roles_user_id_fkey(status)").in("role", ["admin", "pa"]);
    const recipients = new Set((roles ?? []).filter((r) => r.profile?.status === "active").map((r) => r.user_id));
    if (readError || recipients.size === 0) {
      console.error(`Team not told (${title}): no one to tell.`);
      return;
    }
    const { error: insertError } = await admin.from("notifications").insert(
      [...recipients].map((userId) => ({
        user_id: userId,
        topic: "appointments" as const,
        title,
        body,
        link: `/clinic/diary/${appointmentId}`,
      })),
    );
    if (insertError) console.error(`Team not told (${title}).`);
  } catch {
    console.error(`Team not told (${title}).`);
  }
}

/** What staff are told about the messages after a booking, a cancellation or a move. */
export function deliveryLine(delivery: Delivery | null): string {
  if (!delivery) return "The patient could not be messaged; please let them know.";
  if (delivery.email === "suspended") return "The patient's account is not active, so no message was sent.";
  const sent = [delivery.email === "sent" ? "email" : null, delivery.whatsapp === "sent" ? "WhatsApp" : null].filter(Boolean);
  if (sent.length) return `The patient was told by ${sent.join(" and ")}.`;
  if (delivery.email === "failed" || delivery.whatsapp === "failed") return "The message to the patient failed; please let them know.";
  return "The patient has messages switched off for appointments; please let them know.";
}
