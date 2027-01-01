import "server-only";

import { addDays, isoWeekday, todayInLondon } from "@/lib/calendar/time";
import { CONTACT_TAGS } from "@/lib/contacts/constants";
import { missingVideoLinks } from "@/lib/data/appointments";
import { getContactInbox, getPatientInbox } from "@/lib/data/patient-messages";
import { contactsAddedSince } from "@/lib/ghl/client";
import { BRIDGE_PAID_TAG } from "@/lib/offers/bridge";
import { pendingClient } from "@/lib/supabase/pending";

export const STAGES = [
  { key: "not_booked", title: "Enquiry", hint: "Waiting for a reply, new in GoHighLevel in the last 30 days, or registered and never booked" },
  { key: "booked", title: "Booked", hint: "Next appointment booked, bloods in or not needed" },
  { key: "bloods_pending", title: "Bloods pending", hint: "Booked, and bloods needed before the appointment are not in" },
  { key: "seen", title: "Seen", hint: "Seen in the last two weeks, nothing booked yet" },
  { key: "follow_up_due", title: "Follow-up due", hint: "Follow-up from the latest signed note due within two weeks or overdue, not booked" },
] as const;
export type StageKey = (typeof STAGES)[number]["key"] | "lapsed";

export type PipelinePatient = {
  patientId: string;
  name: string;
  dateOfBirth: string;
  hasContact: boolean;
  stage: StageKey;
  nextAppointmentAt: string | null;
  nextAppointmentType: string | null;
  lastSeenAt: string | null;
  followUpIn: string | null;
  followUpDueOn: string | null;
};

/** Someone waiting for the clinic to reply: their last message or call was to the clinic. */
export type AwaitingReply = {
  key: string;
  name: string;
  href: string;
  lastAt: string;
  channel: string;
  /** No reply within a working day. */
  overdue: boolean;
  isPatient: boolean;
};

/** Every patient the PA or admin can open, in their stage. The database decides the stage and checks the role. */
export async function getAdminPipeline(): Promise<PipelinePatient[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.rpc("admin_pipeline");
  if (error) throw new Error("Could not load the admin pipeline.");
  return data.map((r) => ({
    patientId: r.patient_id,
    name: r.patient_name,
    dateOfBirth: r.date_of_birth,
    hasContact: Boolean(r.ghl_contact_id),
    stage: r.stage as StageKey,
    nextAppointmentAt: r.next_appointment_at,
    nextAppointmentType: r.next_appointment_type,
    lastSeenAt: r.last_seen_at,
    followUpIn: r.follow_up_in,
    followUpDueOn: r.follow_up_due_on,
  }));
}

export type VisitCheck = {
  appointmentId: string;
  patientId: string;
  name: string;
  startsAt: string;
  type: string | null;
  /** What is still missing, in the order the office should chase it. Empty when ready. */
  missing: string[];
};

/** Visits in the next 14 days and what is missing for each. Null when the check could not run, never an all-clear. */
export async function getVisitChecks(): Promise<VisitCheck[] | null> {
  const { data, error } = await (await pendingClient()).rpc("before_visit_checks");
  if (error) return null;
  const withoutLink = await missingVideoLinks(data.map((r) => r.appointment_id));
  if (!withoutLink) return null;
  return data.map((r) => ({
    appointmentId: r.appointment_id,
    patientId: r.patient_id,
    name: r.patient_name,
    startsAt: r.starts_at,
    type: r.appointment_type,
    missing: [
      withoutLink.has(r.appointment_id) ? "No video link" : "",
      r.consent_missing ? "Consent form not signed" : "",
      r.identity_unchecked ? "Photo ID not checked" : "",
      r.bloods_missing ? "Bloods not in" : "",
      r.results_waiting > 0 ? `${r.results_waiting} ${r.results_waiting === 1 ? "report" : "reports"} not released` : "",
      r.unpaid > 0 ? `${r.unpaid} unpaid ${r.unpaid === 1 ? "request" : "requests"}` : "",
    ].filter(Boolean),
  }));
}

/** One working day ago: 24 hours back, with Saturday and Sunday not counted. Bank holidays are not skipped. */
function oneWorkingDayAgo(now = new Date()): number {
  let at = now.getTime() - 86_400_000;
  while (isoWeekday(todayInLondon(new Date(at))) > 5) at -= 86_400_000;
  return at;
}

/**
 * Enquiries and patients whose last message or call came in and has had no reply, oldest first. Calls count:
 * a missed call shows as an inbound call. Taken from the GoHighLevel conversations already mirrored in Clinic Hub.
 */
export async function getAwaitingReply(): Promise<AwaitingReply[]> {
  const [contacts, patients] = await Promise.all([getContactInbox().catch(() => []), getPatientInbox().catch(() => [])]);
  const cutoff = oneWorkingDayAgo();
  const since = Date.now() - 30 * 86_400_000;
  const rows: AwaitingReply[] = [
    ...contacts
      .filter((c) => c.lastDirection === "inbound" && Date.parse(c.lastAt) > since)
      .map((c) => ({
        key: `c-${c.contactId}`,
        name: c.label,
        href: `/clinic/patient-messages/contact/${encodeURIComponent(c.contactId)}`,
        lastAt: c.lastAt,
        channel: c.lastChannel,
        overdue: Date.parse(c.lastAt) < cutoff,
        isPatient: false,
      })),
    ...patients
      .filter((p) => p.lastDirection === "inbound" && Date.parse(p.lastAt) > since)
      .map((p) => ({
        key: `p-${p.patientId}`,
        name: p.patientName,
        href: `/clinic/patient-messages/${p.patientId}`,
        lastAt: p.lastAt,
        channel: p.lastChannel,
        overdue: Date.parse(p.lastAt) < cutoff,
        isPatient: true,
      })),
  ];
  return rows.sort((a, b) => a.lastAt.localeCompare(b.lastAt));
}

/** Patients this person can open whose birthday is today or in the next six days. */
export async function getUpcomingBirthdays(today = todayInLondon()): Promise<{ patientId: string; name: string; on: string; age: number }[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("patient_profiles").select("id, first_name, last_name, date_of_birth").is("archived_at", null);
  if (error) return [];
  const patients = data.map((p) => ({ patientId: p.id, name: `${p.first_name} ${p.last_name}`, dateOfBirth: p.date_of_birth }));
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  return patients
    .flatMap((p) => {
      const md = p.dateOfBirth.slice(5, 10);
      const on = days.find((d) => d.slice(5, 10) === md || (md === "02-29" && d.slice(5, 10) === "02-28" && Number(d.slice(0, 4)) % 4 !== 0));
      return on ? [{ patientId: p.patientId, name: p.name, on, age: Number(on.slice(0, 4)) - Number(p.dateOfBirth.slice(0, 4)) }] : [];
    })
    .sort((a, b) => a.on.localeCompare(b.on));
}

/** Someone new in GoHighLevel who is not a patient in Clinic Hub yet. */
/** `href` is their conversation, or null when there is no message this person can read. */
export type NewEnquiry = { key: string; contactId: string; name: string; href: string | null; addedAt: string; source: string | null };

// Contacts that are not enquiries: the clinic's professional contacts, the women's health email list and
// twelve-week bridge buyers (Cécile books those).
const NOT_ENQUIRY_TAGS = new Set<string>([...Object.values(CONTACT_TAGS), "womens-health-list", "womens-health-guide-pending", BRIDGE_PAID_TAG]);

/**
 * Every contact added to GoHighLevel in the last 30 days who is not linked to a patient in Clinic Hub, newest
 * first: website forms, calls and WhatsApp alike, whether or not the clinic has replied. Empty if GoHighLevel
 * cannot be reached, so the rest of the pipeline still shows.
 */
export async function getNewEnquiries(): Promise<NewEnquiry[]> {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const contacts = await contactsAddedSince(since).catch(() => []);
  if (!contacts.length) return [];
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("patient_profiles")
    .select("ghl_contact_id")
    .in(
      "ghl_contact_id",
      contacts.map((c) => c.id),
    );
  if (error) return [];
  const patients = new Set(data.map((p) => p.ghl_contact_id));
  const enquiries = contacts.filter((c) => !patients.has(c.id) && !c.tags.some((t) => NOT_ENQUIRY_TAGS.has(t)));
  const conversations = new Set((await getContactInbox().catch(() => [])).map((c) => c.contactId));
  return enquiries.map((c) => ({
    key: `n-${c.id}`,
    contactId: c.id,
    name: c.name,
    href: conversations.has(c.id) ? `/clinic/patient-messages/contact/${encodeURIComponent(c.id)}` : null,
    addedAt: c.addedAt,
    source: c.source,
  }));
}
