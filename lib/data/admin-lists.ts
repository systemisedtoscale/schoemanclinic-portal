import "server-only";

import { firstFreeTimes, isFree, whoSuits, type OpenTime, type SlotCache } from "@/lib/admin-lists/match";
import { OUTCOMES, oneOf, PRIORITIES, RESPONSES, WANTS, type Outcome, type Priority, type Response, type Wants } from "@/lib/admin-lists/constants";
import type { AppointmentFormat } from "@/lib/booking/formats";
import { clinicianTime, type ClinicianTime } from "@/lib/booking/slots";
import { todayInLondon } from "@/lib/calendar/time";
import { ORDER_STATUS_LABELS } from "@/lib/orders/constants";
import { pendingClient } from "@/lib/supabase/pending";

export type TeamMember = { staffId: string; profileId: string; name: string; role: string };

/** The active team, by name. */
export async function getTeam(): Promise<TeamMember[]> {
  const { data, error } = await (await pendingClient()).rpc("get_staff_directory");
  if (error) throw new Error("Could not load the team.");
  return data.map((d) => ({ staffId: d.staff_id, profileId: d.profile_id, name: d.full_name, role: d.clinical_role }));
}

// Follow-ups -------------------------------------------------------------------------------------------

export type FollowUpReminder = {
  appointmentId: string;
  patientId: string;
  name: string;
  lastSeenAt: string;
  lastType: string;
  clinicianId: string | null;
  dueOn: string | null;
  ownerId: string | null;
  firstOn: string | null;
  secondOn: string | null;
  outcome: Outcome | null;
  comment: string | null;
  /** Their next booking: the follow-up is then done by itself. */
  bookedFor: string | null;
};

/** Follow-ups due within two weeks or overdue, and those the office recorded whose patient has since booked. */
export async function getFollowUpReminders(): Promise<FollowUpReminder[]> {
  const { data, error } = await (await pendingClient()).rpc("follow_up_reminder_list");
  if (error) throw new Error("Could not load the follow-ups.");
  return data.map((r) => ({
    appointmentId: r.appointment_id,
    patientId: r.patient_id,
    name: r.patient_name,
    lastSeenAt: r.last_seen_at,
    lastType: r.last_type,
    clinicianId: r.clinician_id,
    dueOn: r.due_on,
    ownerId: r.owner_id,
    firstOn: r.first_reminder_on,
    secondOn: r.second_reminder_on,
    outcome: oneOf(OUTCOMES, r.outcome),
    comment: r.comment,
    bookedFor: r.next_starts_at,
  }));
}

// Moved and cancelled appointments -----------------------------------------------------------------------

export type AppointmentChange = {
  id: string;
  appointmentId: string;
  patientId: string;
  name: string;
  kind: "moved" | "cancelled";
  type: string;
  durationMin: number;
  format: AppointmentFormat | null;
  fromStartsAt: string;
  fromClinicianId: string | null;
  toStartsAt: string | null;
  toClinicianId: string | null;
  changedAt: string;
  changedByName: string | null;
  reason: string | null;
  contactedOn: string | null;
  comment: string | null;
  archived: boolean;
  nextStartsAt: string | null;
  nextType: string | null;
};

/** Moved and cancelled appointments, newest first, with the patient's next booking after the change. */
export async function getAppointmentChanges(): Promise<AppointmentChange[]> {
  const { data, error } = await (await pendingClient()).rpc("appointment_change_list");
  if (error) throw new Error("Could not load the moved and cancelled appointments.");
  return data.map((r) => ({
    id: r.id,
    appointmentId: r.appointment_id,
    patientId: r.patient_id,
    name: r.patient_name,
    kind: r.kind === "moved" ? "moved" : "cancelled",
    type: r.appointment_type,
    durationMin: r.duration_min,
    format: r.format,
    fromStartsAt: r.from_starts_at,
    fromClinicianId: r.from_clinician_id,
    toStartsAt: r.to_starts_at,
    toClinicianId: r.to_clinician_id,
    changedAt: r.changed_at,
    changedByName: r.changed_by_name,
    reason: r.reason,
    contactedOn: r.contacted_on,
    comment: r.comment,
    archived: r.archived_at !== null,
    nextStartsAt: r.next_starts_at,
    nextType: r.next_type,
  }));
}

// The waiting list -----------------------------------------------------------------------------------------

export type WaitingEntry = {
  id: string;
  patientId: string;
  name: string;
  appointmentId: string | null;
  /** The booking behind the entry is still to come. */
  hasLiveBooking: boolean;
  currentStartsAt: string | null;
  currentType: string | null;
  currentClinicianId: string | null;
  currentFormat: AppointmentFormat | null;
  durationMin: number | null;
  /** Null where the appointment needs none. */
  bloodsIn: boolean | null;
  clinicianId: string | null;
  format: AppointmentFormat | null;
  wants: Wants;
  priority: Priority;
  comment: string | null;
  contactedOn: string | null;
  offeredStartsAt: string | null;
  offeredClinicianId: string | null;
  response: Response | null;
  addedAt: string;
};

/** Who is waiting for a different time, most urgent first. */
export async function getWaitingList(): Promise<WaitingEntry[]> {
  const { data, error } = await (await pendingClient()).rpc("open_waiting_list");
  if (error) throw new Error("Could not load the waiting list.");
  const now = Date.now();
  return data.map((r) => ({
    id: r.id,
    patientId: r.patient_id,
    name: r.patient_name,
    appointmentId: r.appointment_id,
    hasLiveBooking: (r.current_status === "booked" || r.current_status === "confirmed") && r.current_starts_at !== null && Date.parse(r.current_starts_at) > now,
    currentStartsAt: r.current_starts_at,
    currentType: r.current_type,
    currentClinicianId: r.current_clinician_id,
    currentFormat: r.current_format,
    durationMin: r.duration_min,
    bloodsIn: r.bloods_in,
    clinicianId: r.clinician_id,
    format: r.format,
    wants: oneOf(WANTS, r.wants) ?? "any",
    priority: oneOf(PRIORITIES, r.priority) ?? "medium",
    comment: r.comment,
    contactedOn: r.contacted_on,
    offeredStartsAt: r.offered_starts_at,
    offeredClinicianId: r.offered_clinician_id,
    response: oneOf(RESPONSES, r.response),
    addedAt: r.created_at,
  }));
}

/** How far ahead free times are looked for. */
export const LOOK_AHEAD_DAYS = 42;

export type FreedSlot = { key: string; staffId: string; startsAt: string; durationMin: number; kind: "moved" | "cancelled"; suits: WaitingEntry[] };
export type Openings = {
  /** Times a move or cancellation left free that are still free, soonest first, with who they suit. */
  freed: FreedSlot[];
  /** The first free times that suit each entry, by entry id. */
  free: Map<string, OpenTime[]>;
  /** Clinicians whose diary could not be read, so nothing is shown for them. */
  unread: string[];
  /** Clinicians whose Google Calendar could not be read: their free times rest on Clinic Hub bookings alone. */
  googleUnread: string[];
};

/** How long the page waits for Google Calendar in all. */
const GOOGLE_BUDGET_MS = 12_000;

/** What the clinicians' diaries hold for the people waiting: read live each time, never stored. */
export async function getOpenings(entries: WaitingEntry[], changes: AppointmentChange[], team: TeamMember[]): Promise<Openings> {
  if (entries.length === 0) return { freed: [], free: new Map(), unread: [], googleUnread: [] };
  const doctorIds = new Set(team.filter((t) => t.role === "doctor").map((t) => t.staffId));
  const wanted = new Set(entries.flatMap((e) => (e.clinicianId ? [e.clinicianId] : [...doctorIds])));
  const clinicians = team.filter((t) => wanted.has(t.staffId));
  const fromDay = todayInLondon();

  const places = await (await pendingClient()).from("locations").select("id, kind");
  if (places.error) throw new Error("Could not load the places.");
  const placeKinds = new Map(places.data.map((p) => [p.id, p.kind as string]));

  // One limit for every calendar, so a slow Google never holds the whole page up.
  const deadline = Date.now() + GOOGLE_BUDGET_MS;
  const times = new Map<string, ClinicianTime>();
  const unread: string[] = [];
  await Promise.all(
    clinicians.map(async (c) => {
      try {
        times.set(c.staffId, await clinicianTime({ staffId: c.staffId, clinicianUserId: c.profileId, fromDay, days: LOOK_AHEAD_DAYS, deadline }));
      } catch {
        unread.push(c.name);
      }
    }),
  );

  const until = Date.now() + LOOK_AHEAD_DAYS * 86_400_000;
  const freed = new Map<string, FreedSlot>();
  for (const change of changes) {
    const staffId = change.fromClinicianId;
    const time = staffId ? times.get(staffId) : undefined;
    if (!staffId || !time || Date.parse(change.fromStartsAt) > until) continue;
    const key = `${staffId}-${change.fromStartsAt}`;
    const slot = { staffId, startsAt: change.fromStartsAt, durationMin: change.durationMin, patientId: change.patientId };
    if (freed.has(key)) continue;
    const suits = whoSuits(entries, slot, time, doctorIds, placeKinds);
    if (suits.length === 0 && !isFree(time, slot.startsAt, slot.durationMin)) continue;
    freed.set(key, { key, staffId, startsAt: slot.startsAt, durationMin: slot.durationMin, kind: change.kind, suits });
  }

  const cache: SlotCache = new Map();
  return {
    freed: [...freed.values()].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    free: new Map(entries.map((e) => [e.id, firstFreeTimes(e, times, doctorIds, placeKinds, fromDay, LOOK_AHEAD_DAYS, cache)])),
    unread,
    googleUnread: clinicians.filter((c) => times.get(c.staffId)?.googleFailed).map((c) => c.name),
  };
}

// New patients -----------------------------------------------------------------------------------------------

export type NewPatient = {
  patientId: string;
  name: string;
  addedAt: string;
  referredBy: string | null;
  /** When the registration form was signed. */
  registeredAt: string | null;
  hasAccount: boolean;
  firstAppointmentAt: string | null;
  clinicianId: string | null;
  bloods: string;
  /** When their first consultation letter was signed. */
  letterSignedAt: string | null;
};

/** Patients added in the last 60 days and how far each has got, all read from their records. Imported ones are left out. */
export async function getNewPatients(): Promise<NewPatient[]> {
  const supabase = await pendingClient();
  const patients = await supabase
    .from("patient_profiles")
    .select("id, first_name, last_name, created_at, user_id")
    .is("archived_at", null)
    .is("semble_patient_id", null)
    .gte("created_at", new Date(Date.now() - 60 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(200);
  if (patients.error) throw new Error("Could not load the new patients.");
  const ids = patients.data.map((p) => p.id);
  if (ids.length === 0) return [];
  const [registrations, referrers, appointments, orders, letters] = await Promise.all([
    supabase.from("patient_registrations").select("patient_id, submitted_at, heard_about, referred_by").in("patient_id", ids),
    supabase.from("patient_referrers").select("patient_id, referred_by_patient_id, source").in("patient_id", ids),
    supabase.from("appointments").select("patient_id, starts_at, clinician_id").in("patient_id", ids).in("status", ["booked", "confirmed", "completed"]).order("starts_at"),
    supabase.from("lab_orders").select("patient_id, status").in("patient_id", ids).neq("status", "cancelled").order("created_at", { ascending: false }),
    supabase.from("letters").select("patient_id, signed_at").in("patient_id", ids).eq("status", "signed").eq("kind", "consultation").is("archived_at", null).order("signed_at"),
  ]);
  if (registrations.error || referrers.error || appointments.error || orders.error || letters.error) throw new Error("Could not load the new patients.");
  const referrerIds = referrers.data.flatMap((r) => r.referred_by_patient_id ?? []);
  const people = referrerIds.length ? await supabase.from("patient_profiles").select("id, first_name, last_name").in("id", referrerIds) : { data: [], error: null };
  if (people.error) throw new Error("Could not load the new patients.");
  const names = new Map(people.data.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  // Each list is in order, so the first row found for a patient is the one wanted.
  return patients.data.map((p) => {
    const registration = registrations.data.find((r) => r.patient_id === p.id);
    // What the team recorded comes before what the patient wrote on their form.
    const checked = referrers.data.find((r) => r.patient_id === p.id);
    const first = appointments.data.find((a) => a.patient_id === p.id);
    const order = orders.data.find((o) => o.patient_id === p.id);
    return {
      patientId: p.id,
      name: `${p.first_name} ${p.last_name}`,
      addedAt: p.created_at,
      referredBy: (checked?.referred_by_patient_id ? names.get(checked.referred_by_patient_id) : checked?.source) ?? registration?.referred_by ?? registration?.heard_about ?? null,
      registeredAt: registration?.submitted_at ?? null,
      hasAccount: p.user_id !== null,
      firstAppointmentAt: first?.starts_at ?? null,
      clinicianId: first?.clinician_id ?? null,
      bloods: order ? ORDER_STATUS_LABELS[order.status] : "None ordered",
      letterSignedAt: letters.data.find((l) => l.patient_id === p.id)?.signed_at ?? null,
    };
  });
}
