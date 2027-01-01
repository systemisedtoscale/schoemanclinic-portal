import "server-only";

import { isSubtype, isVideoAppointment, type AppointmentFormat, type AppointmentSubtype } from "@/lib/booking/formats";
import { londonParts } from "@/lib/calendar/time";
import { formatDayDate } from "@/lib/format";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

export type AppointmentRow = {
  id: string;
  startsAt: string;
  durationMin: number;
  type: string;
  status: string;
  clinicianName: string | null;
  locationName: string | null;
  /** The Google Meet link of a video appointment. */
  videoLink: string | null;
  /** A video appointment still to come with no link to join it. */
  missingLink: boolean;
  /** How it is held; empty for bookings made before formats. */
  format: AppointmentFormat | null;
  /** What a follow-up is for, where the type asks. */
  subtype: AppointmentSubtype | null;
};

/** A booked video appointment still to come that has no link to join it. */
function isMissingLink(a: { status: string; starts_at: string; video_link: string | null; format: AppointmentFormat | null; location: { kind: string } | null; kind: { location_kind: string } | null }): boolean {
  return (
    !a.video_link &&
    (a.status === "booked" || a.status === "confirmed") &&
    Date.parse(a.starts_at) > Date.now() &&
    isVideoAppointment({ format: a.format, placeKind: a.location?.kind, typeKind: a.kind?.location_kind })
  );
}

/** One patient's appointments from today on, earliest first. Row-level security decides who may read them. */
export async function getUpcomingAppointments(patientId: string): Promise<AppointmentRow[]> {
  const supabase = await createClient();
  const [appointments, directory, locations] = await Promise.all([
    (await pendingClient())
      .from("appointments")
      .select("id, starts_at, duration_min, type, status, clinician_id, location_id, format, subtype, video_link, location:locations(kind), kind:appointment_types(location_kind)")
      .eq("patient_id", patientId)
      .gte("starts_at", new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString())
      .order("starts_at"),
    supabase.rpc("get_staff_directory"),
    supabase.from("locations").select("id, name"),
  ]);
  if (appointments.error || directory.error || locations.error) throw new Error("Could not load the appointments.");
  const names = new Map(directory.data.map((d) => [d.staff_id, d.full_name]));
  const places = new Map(locations.data.map((l) => [l.id, l.name]));
  return appointments.data.map((a) => ({
    id: a.id,
    startsAt: a.starts_at,
    durationMin: a.duration_min,
    type: a.type,
    status: a.status,
    clinicianName: a.clinician_id ? (names.get(a.clinician_id) ?? null) : null,
    locationName: a.location_id ? (places.get(a.location_id) ?? null) : null,
    videoLink: a.video_link,
    missingLink: isMissingLink(a),
    format: a.format,
    subtype: isSubtype(a.subtype) ? a.subtype : null,
  }));
}

export type BookingOptions = {
  types: { id: string; name: string; durationMin: number; locationKind: string; formats: AppointmentFormat[]; subtypes: AppointmentSubtype[] }[];
  clinicians: { staffId: string; profileId: string; name: string; role: string }[];
  /** Where an appointment can be: the clinic sites and video. */
  locations: { id: string; name: string; kind: string }[];
};

/**
 * What can be booked for a patient. A patient or guardian sees the types open to patients and the
 * clinicians on their care team; staff see every active type and every clinician.
 */
export async function getBookingOptions(patientId: string, asPatient: boolean): Promise<BookingOptions> {
  const supabase = await createClient();
  let types = (await pendingClient()).from("appointment_types").select("id, name, duration_min, location_kind, formats, subtypes").eq("active", true).order("name");
  if (asPatient) types = types.eq("bookable_by_patients", true);
  const [typeRows, clinicians, locations] = await Promise.all([
    types,
    asPatient ? supabase.rpc("get_bookable_clinicians", { _patient: patientId }) : supabase.rpc("get_staff_directory"),
    supabase.from("locations").select("id, name, kind").order("name"),
  ]);
  if (typeRows.error || clinicians.error) throw new Error("Could not load the booking options.");
  return {
    types: typeRows.data.map((t) => ({
      id: t.id,
      name: t.name,
      durationMin: t.duration_min,
      locationKind: t.location_kind,
      formats: t.formats,
      subtypes: t.subtypes.filter(isSubtype),
    })),
    clinicians: clinicians.data
      .filter((c) => c.clinical_role === "doctor" || c.clinical_role === "nurse" || c.clinical_role === "health_coach")
      .map((c) => ({ staffId: c.staff_id, profileId: c.profile_id, name: c.full_name, role: c.clinical_role })),
    locations: (locations.data ?? []).map((l) => ({ id: l.id, name: l.name, kind: l.kind })),
  };
}

/** The Google Meet link of each video appointment, by appointment id, through the person's session. */
export async function videoLinksFor(appointmentIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (appointmentIds.length === 0) return out;
  const { data } = await (await pendingClient()).from("appointments").select("id, video_link").in("id", appointmentIds).not("video_link", "is", null);
  for (const row of data ?? []) if (row.video_link) out.set(row.id, row.video_link);
  return out;
}

/** Which of these appointments are video calls with no link yet, through the person's session. Null when it could not be read. */
export async function missingVideoLinks(appointmentIds: string[]): Promise<Set<string> | null> {
  if (appointmentIds.length === 0) return new Set();
  const { data, error } = await (await pendingClient())
    .from("appointments")
    .select("id, status, starts_at, video_link, format, location:locations(kind), kind:appointment_types(location_kind)")
    .in("id", appointmentIds);
  return error ? null : new Set(data.filter(isMissingLink).map((a) => a.id));
}

export type NoteAppointmentOption = { id: string; label: string; startsAt: string };

/**
 * The patient's appointments a note can be linked to: from 60 days ago to 90 days ahead, newest
 * first, through the person's own session. Cancelled ones are left out.
 */
export async function getNoteAppointments(patientId: string): Promise<NoteAppointmentOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("appointments")
    .select("id, starts_at, type, status")
    .eq("patient_id", patientId)
    .neq("status", "cancelled")
    .gte("starts_at", new Date(Date.now() - 60 * 86_400_000).toISOString())
    .lte("starts_at", new Date(Date.now() + 90 * 86_400_000).toISOString())
    .order("starts_at", { ascending: false })
    .limit(40);
  if (error) return [];
  return data.map((a) => ({ id: a.id, startsAt: a.starts_at, label: `${formatDayDate(a.starts_at)}, ${londonParts(a.starts_at).time ?? ""} · ${a.type}` }));
}
