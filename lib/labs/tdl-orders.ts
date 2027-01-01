import "server-only";

import { azure, blobUrl, containerUrl } from "@/lib/labs/azure";
import { tdlOrderNumber } from "@/lib/labs/hl7";
import { OrderError, writeTdlOrder, type OrderProblem } from "@/lib/labs/hl7-order";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * Sends paid blood test orders to TDL: one HL7 file an order, written into their requests container.
 *
 * TDL_AZURE_REQUESTS_URL is that container's address with a signature allowing files to be created. A
 * secret: Vercel, marked Sensitive. TDL_ORDERS_LIVE=true, set only once TDL has approved the request
 * form and moved us off their test account, sends patients' orders. Until then only a made-up order can
 * be sent, by an admin, so no patient's details reach a test system.
 */

export function isTdlRequestsConfigured(): boolean {
  return containerUrl(process.env.TDL_AZURE_REQUESTS_URL) !== null;
}

export function areTdlOrdersLive(): boolean {
  return process.env.TDL_ORDERS_LIVE === "true" && isTdlRequestsConfigured();
}

/** True once TDL has the file. The same order always has the same file name, so it is never there twice. */
async function upload(orderNumber: string, message: string): Promise<boolean> {
  const container = containerUrl(process.env.TDL_AZURE_REQUESTS_URL);
  if (!container) return false;
  try {
    const response = await azure(blobUrl(container, `${orderNumber}.hl7`), "PUT", message);
    // Already there: an earlier try arrived. Azure uses 409 for other refusals too, which are failures.
    return response.ok || response.headers.get("x-ms-error-code") === "BlobAlreadyExists";
  } catch {
    return false;
  }
}

export type SendOutcome = "sent" | "failed" | "nothing";

/** Sends one paid order, if it is for TDL and not already sent. Never throws: the payment stands either way. */
export async function sendTdlOrder(orderId: string): Promise<SendOutcome> {
  if (!areTdlOrdersLive()) return "nothing";
  try {
    const admin = pendingAdmin(createAdminClient());
    const claimed = await admin.rpc("claim_tdl_order", { _order: orderId });
    if (claimed.error) throw new Error("not claimed");
    const request = claimed.data[0];
    if (!request) return "nothing";
    let problem: OrderProblem | "upload" | null = null;
    try {
      const orderNumber = tdlOrderNumber(request.barcode);
      const message = writeTdlOrder(
        {
          orderNumber,
          clinicRef: request.clinic_ref,
          surname: request.surname,
          forename: request.forename,
          dateOfBirth: request.date_of_birth,
          sex: request.sex,
          panelCode: request.panel_code,
          panelName: request.panel_name,
          clinicalNotes: request.clinical_notes,
          orderedBy: request.ordered_by,
        },
        { live: true },
      );
      if (!(await upload(orderNumber, message))) problem = "upload";
    } catch (e) {
      problem = e instanceof OrderError ? e.problem : "upload";
    }
    const finished = await admin.rpc("finish_tdl_order", { _order: orderId, _reason: problem });
    if (finished.error) console.error("The outcome of an order to TDL was not recorded.");
    if (!problem) return "sent";
    console.error(`An order did not reach TDL (${problem}).`);
    await tellTeam(["pa"], "A blood test order may not have reached TDL", "Open Lab orders to see why and send it again.");
    return "failed";
  } catch {
    console.error("An order could not be sent to TDL.");
    return "failed";
  }
}

/** After a refund: the lab may already have the order, and has no message for cancelling one. */
export async function warnIfWithTdl(orderId: string): Promise<void> {
  const { data, error } = await pendingAdmin(createAdminClient()).from("tdl_order_messages").select("status").eq("lab_order_id", orderId).maybeSingle();
  if (error) console.error("Could not check whether a refunded order is with TDL.");
  if (data) await tellTeam(["pa", "admin"], "A refunded blood test may be with TDL", "Open Lab orders, then tell TDL the order is cancelled.");
}

/** The team hears in Clinic Hub that an order needs them: a link only, never a name or a test. */
async function tellTeam(roleNames: ("pa" | "admin")[], title: string, body: string): Promise<void> {
  const admin = createAdminClient();
  const roles = await admin.from("user_roles").select("user_id, profile:profiles!user_roles_user_id_fkey!inner(status)").in("role", roleNames);
  const people = [...new Set((roles.data ?? []).filter((r) => r.profile?.status !== "suspended").map((r) => r.user_id))];
  if (people.length === 0) return;
  const { error } = await admin.from("notifications").insert(
    people.map((userId) => ({
      user_id: userId,
      topic: "results" as const,
      title,
      body,
      link: "/clinic/orders",
    })),
  );
  if (error) console.error("Notice of an unsent TDL order not saved.");
}

/** Daily: orders paid in the last days that never went, and those that failed. */
export async function sendWaitingTdlOrders(budgetMs: number): Promise<{ sent: number; failed: number }> {
  const totals = { sent: 0, failed: 0 };
  if (!areTdlOrdersLive()) return totals;
  const until = Date.now() + budgetMs;
  const waiting = await pendingAdmin(createAdminClient()).rpc("tdl_orders_to_send");
  if (waiting.error) throw new Error("Could not read the orders waiting for TDL.");
  for (const { lab_order_id: id } of waiting.data) {
    // One order can take as long as TDL's own time limit.
    if (until - Date.now() < 16_000) break;
    const outcome = await sendTdlOrder(id);
    if (outcome !== "nothing") totals[outcome] += 1;
  }
  return totals;
}

/** A made-up patient, marked as a test, for checking the connection with TDL. Returns its order number. */
export async function sendTdlTestOrder(): Promise<string | null> {
  const orderNumber = `TEST${String(Date.now() % 1_000_000).padStart(6, "0")}`;
  const message = writeTdlOrder(
    { orderNumber, clinicRef: "TEST0001", surname: "Example", forename: "Test", dateOfBirth: "1980-01-01", sex: "F", panelCode: "GS1", panelName: "Test panel", clinicalNotes: "Test order, please ignore", orderedBy: "The Schoeman Clinic" },
    { live: false },
  );
  return (await upload(orderNumber, message)) ? orderNumber : null;
}
