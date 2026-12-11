import "server-only";

import { londonParts } from "@/lib/calendar/time";
import { isGhlConfigured } from "@/lib/env";
import { formatDate, formatDayDate } from "@/lib/format";
import { addContactNote, deleteContactNote, GhlError, updateContactNote } from "@/lib/ghl/client";
import { SUPPLY_STATUS_LABELS, type SupplyStatus } from "@/lib/supply-orders/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

type Summary = {
  contact_id: string | null;
  note_id: string | null;
  note_contact_id: string | null;
  next_appointment: { starts_at: string; type: string; place: string; video: boolean; clinician: string } | null;
  orders: { supplier: string; kind: string; sent_on: string; status: SupplyStatus; tracking: string | null }[];
  repeat: { status: string; paid: boolean; withdrawn: boolean; requested_at: string } | null;
  bloods: { status: string; created_at: string } | null;
};

const REPEAT_WORDS: Record<string, string> = {
  requested: "with the clinic, waiting for a decision",
  approved: "approved, being prepared",
  sent_to_pharmacy: "sent to the pharmacy",
  declined: "declined (the clinic has been in touch)",
};

const BLOODS_WORDS: Record<string, string> = {
  sent_to_patient: "ordered, waiting for payment",
  paid: "paid, waiting for the sample",
  sample_taken: "sample taken, results awaited",
  results_in: "results in, waiting for a doctor",
  reviewed: "reviewed by a doctor",
};

/** The note's text: admin details only, for the receptionist to answer "where is my order?" and the like. */
function noteText(s: Summary): string {
  const lines = [`Clinic Hub admin details (updated ${formatDate(new Date().toISOString())}, ${londonParts(new Date().toISOString()).time}). No clinical information.`];
  if (s.next_appointment) {
    const a = s.next_appointment;
    lines.push(`Next appointment: ${formatDayDate(a.starts_at)} at ${londonParts(a.starts_at).time}, ${a.type}${a.clinician ? ` with ${a.clinician}` : ""}, ${a.video ? "video call (link sent by email)" : a.place || "in clinic"}.`);
  } else lines.push("Next appointment: none booked.");
  if (s.orders.length) {
    lines.push("Orders sent:");
    for (const o of s.orders) {
      lines.push(`- ${o.kind === "supplement" ? "Supplements" : "Prescription"} to ${o.supplier}, sent ${formatDate(o.sent_on)}: ${SUPPLY_STATUS_LABELS[o.status] ?? o.status}${o.tracking ? `, tracking ${o.tracking}` : ""}.`);
    }
  }
  if (s.repeat && !s.repeat.withdrawn) {
    const stage = !s.repeat.paid && s.repeat.status === "requested" ? "waiting for the fee to be paid" : (REPEAT_WORDS[s.repeat.status] ?? s.repeat.status);
    lines.push(`Latest repeat prescription request (${formatDate(s.repeat.requested_at)}): ${stage}.`);
  }
  if (s.bloods) lines.push(`Latest blood test: ${BLOODS_WORDS[s.bloods.status] ?? s.bloods.status} (ordered ${formatDate(s.bloods.created_at)}).`);
  return lines.join("\n");
}

/**
 * Brings the patient's admin note on their GoHighLevel contact up to date: one note, changed in place,
 * added again if someone deleted it. Nothing happens for a patient without a GoHighLevel contact, or
 * when GoHighLevel is not connected. Never throws: a failure is logged.
 */
export async function refreshAdminNote(patientId: string): Promise<void> {
  if (!isGhlConfigured()) return;
  try {
    const admin = pendingAdmin(createAdminClient());
    const { data, error } = await admin.rpc("ghl_admin_summary", { _patient: patientId });
    if (error || !data) return;
    const summary = data as unknown as Summary;
    if (!summary.contact_id) return;
    const text = noteText(summary);
    // The contact changed (relinked): the old contact loses this patient's note.
    if (summary.note_id && summary.note_contact_id && summary.note_contact_id !== summary.contact_id) {
      await deleteContactNote(summary.note_contact_id, summary.note_id).catch(() => console.error("Old GoHighLevel admin note not removed."));
      summary.note_id = null;
    }
    if (summary.note_id) {
      try {
        await updateContactNote(summary.contact_id, summary.note_id, text);
        return;
      } catch (e) {
        if (!(e instanceof GhlError && e.status === 404)) throw e;
      }
    }
    const noteId = await addContactNote(summary.contact_id, text);
    await admin.rpc("save_ghl_admin_note", { _patient: patientId, _contact: summary.contact_id, _note: noteId });
  } catch {
    console.error("GoHighLevel admin note not updated.");
  }
}

/**
 * The daily catch-up: patients whose next appointment has just passed, or whose orders changed in the
 * last day, so their notes stay right without waiting for the next change. A few seconds at most.
 */
export async function refreshRecentAdminNotes(budgetMs = 10_000): Promise<number> {
  if (!isGhlConfigured()) return 0;
  const start = Date.now();
  const admin = pendingAdmin(createAdminClient());
  const dayAgo = new Date(Date.now() - 26 * 3600_000).toISOString();
  const [appointments, orders] = await Promise.all([
    admin.from("appointments").select("patient_id").gte("starts_at", dayAgo).lt("starts_at", new Date().toISOString()).limit(200),
    admin.from("supply_orders").select("patient_id").gte("updated_at", dayAgo).limit(200),
  ]);
  const patients = [...new Set([...(appointments.data ?? []), ...(orders.data ?? [])].map((r) => r.patient_id))];
  let done = 0;
  for (const id of patients) {
    if (Date.now() - start > budgetMs) break;
    await refreshAdminNote(id);
    done += 1;
  }
  return done;
}
