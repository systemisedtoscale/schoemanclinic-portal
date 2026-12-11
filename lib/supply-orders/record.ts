import "server-only";

import { after } from "next/server";

import { refreshAdminNote } from "@/lib/ghl/admin-note";
import { pendingClient } from "@/lib/supabase/pending";

/**
 * Adds the order to what the patient sees on their prescriptions page: where it went, when and what,
 * once a prescription has gone to a pharmacy. Through the doctor's own session, so the order policy
 * decides. A failure here never undoes the sending; it is logged for the team to add by hand.
 */
export async function recordSentOrder({ patientId, requestId, supplier, items }: { patientId: string; requestId: string; supplier: string; items: string[] }): Promise<void> {
  const summary = items.filter(Boolean).join(", ").slice(0, 500) || "Prescription";
  const { error } = await (await pendingClient()).from("supply_orders").insert({
    patient_id: patientId,
    supplier: supplier.slice(0, 120),
    kind: "prescription",
    items: summary,
    repeat_request_id: requestId,
  });
  if (error) console.error("Order sent but not added to the patient's tracking.");
  else after(() => refreshAdminNote(patientId));
}
