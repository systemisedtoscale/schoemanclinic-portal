import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { handleCardSaved } from "@/lib/cards/webhook";
import { handleBridgePaid } from "@/lib/offers/bridge-paid";
import { isStripeConfigured } from "@/lib/env";
import { sendTdlOrder } from "@/lib/labs/tdl-orders";
import { announceOrderPaid } from "@/lib/orders/notify";
import { announceRequest } from "@/lib/prescriptions/notify";
import { verifyStripeSignature } from "@/lib/stripe/client";
import { handleRefundEvent, REFUND_EVENTS } from "@/lib/stripe/refund-events";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

const PAID_EVENTS = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

const sessionSchema = z.object({
  id: z.string().max(255),
  payment_status: z.string(),
  amount_total: z.number().int().nullable(),
  currency: z.string().nullable(),
  payment_intent: z.string().max(255).nullable(),
  metadata: z.record(z.string(), z.string()).nullable(),
  // Set when the session came from a payment link (payment requests sent from the Billing tab).
  payment_link: z.string().max(255).nullable().optional(),
});

const eventSchema = z.object({
  id: z.string().max(255),
  type: z.string().max(100),
  data: z.object({ object: z.unknown() }),
});

type PaidSession = z.infer<typeof sessionSchema>;

/** A payment request was paid: recorded once, by the request's id and Stripe's page. */
async function handleChargePaid(eventId: string, eventType: string, s: PaidSession, chargeId: string): Promise<NextResponse> {
  if (s.payment_status !== "paid" || s.currency !== "gbp" || s.amount_total === null) return new NextResponse(null, { status: 200 });
  const admin = createAdminClient();
  const stored = await admin
    .from("webhook_events")
    .insert({ source: "stripe", external_event_id: eventId, event_type: eventType, payload: { session: s.id, patient_charge_id: chargeId, amount_total: s.amount_total } })
    .select("id")
    .single();
  let rowId: string;
  if (stored.error) {
    if (stored.error.code !== "23505") return new NextResponse(null, { status: 500 });
    const existing = await admin.from("webhook_events").select("id, status").eq("source", "stripe").eq("external_event_id", eventId).maybeSingle();
    if (existing.error || !existing.data) return new NextResponse(null, { status: 500 });
    if (existing.data.status !== "received") return new NextResponse(null, { status: 200 });
    rowId = existing.data.id;
  } else rowId = stored.data.id;
  const before = await pendingAdmin(admin).from("patient_charges").select("status, patient_id").eq("id", chargeId).maybeSingle();
  // A request sent as a payment link is matched on its link; an older one on its checkout page.
  const paid = s.payment_link
    ? await pendingAdmin(admin).rpc("mark_charge_link_paid", { _charge: chargeId, _link: s.payment_link, _payment_intent: s.payment_intent ?? "", _amount: s.amount_total })
    : await pendingAdmin(admin).rpc("mark_patient_charge_paid", { _charge: chargeId, _session: s.id, _payment_intent: s.payment_intent ?? "", _amount: s.amount_total });
  if (paid.error) {
    if (paid.error.code !== "22023") return new NextResponse(null, { status: 500 });
    await markFailed(admin, rowId, "A payment request was paid with a different amount. Check and refund it in Stripe.");
    console.error("Stripe payment request not recorded: wrong amount.");
    return new NextResponse(null, { status: 200 });
  }
  // Money arrived that did not pay the request: a second payment on one already paid, or a page or link
  // that is not the request's. It is never silently accepted (S-496): the event is marked failed and PAs
  // and admins are told to refund it in Stripe.
  if (!paid.data) {
    const after = await pendingAdmin(admin).from("patient_charges").select("status, payment_intent, patient_id").eq("id", chargeId).maybeSingle();
    const sameIntent = after.data?.status === "paid" && after.data.payment_intent === (s.payment_intent ?? null);
    if (!sameIntent) {
      await markFailed(admin, rowId, "A payment arrived for a payment request that was already paid, or from a page that is not the request's. Refund it in Stripe.");
      const roles = await admin.from("user_roles").select("user_id").in("role", ["pa", "admin"]);
      const people = [...new Set((roles.data ?? []).map((r) => r.user_id))];
      if (people.length && after.data) {
        const { error } = await admin.from("notifications").insert(
          people.map((userId) => ({
            user_id: userId,
            topic: "payments" as const,
            title: "A payment request was paid twice",
            body: "A second payment arrived for a request already paid. Refund one in Stripe.",
            link: `/clinic/patients/${after.data!.patient_id}?tab=billing`,
          })),
        );
        if (error) console.error("Second payment notice not sent.");
      }
      return new NextResponse(null, { status: 200 });
    }
  }
  await admin.from("webhook_events").update({ status: "processed", processed_at: new Date().toISOString() }).eq("id", rowId);
  // Paid after the team cancelled it: the money arrived, so it is recorded, and PAs and admins are told to check it.
  if (paid.data && before.data?.status === "cancelled") {
    const roles = await admin.from("user_roles").select("user_id").in("role", ["pa", "admin"]);
    const people = [...new Set((roles.data ?? []).map((r) => r.user_id))];
    if (people.length) {
      await admin.from("notifications").insert(
        people.map((userId) => ({
          user_id: userId,
          topic: "payments" as const,
          title: "A cancelled payment request was paid",
          body: "Check it on the patient's Billing tab, and refund it in Stripe if it should not have been paid.",
          link: `/clinic/patients/${before.data!.patient_id}?tab=billing`,
        })),
      );
    }
  }
  return new NextResponse(null, { status: 200 });
}

async function markFailed(admin: ReturnType<typeof createAdminClient>, id: string, error: string): Promise<void> {
  await admin.from("webhook_events").update({ status: "failed", error, processed_at: new Date().toISOString() }).eq("id", id);
}

/**
 * Stripe tells us a repeat prescription fee, a blood test order or a payment request was paid, that one was refunded in its dashboard, or that a card was saved. The signature proves the call is from Stripe;
 * each event is stored once by its id, so a retried event is not handled twice; only the amount and
 * our request id are kept, never the customer's details.
 */
export async function POST(request: NextRequest) {
  if (!isStripeConfigured()) return new NextResponse(null, { status: 404 });
  const raw = await request.text();
  if (raw.length > 256_000 || !verifyStripeSignature(raw, request.headers.get("stripe-signature"))) {
    return new NextResponse(null, { status: 400 });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const event = eventSchema.safeParse(parsedJson);
  if (!event.success) return new NextResponse(null, { status: 400 });
  // A refund made in Stripe's own dashboard is recorded; a refund that fails later tells the admins.
  if (REFUND_EVENTS.has(event.data.type)) {
    const outcome = await handleRefundEvent({ id: event.data.id, type: event.data.type, object: event.data.data.object });
    return new NextResponse(null, { status: outcome === "retry" ? 500 : 200 });
  }
  // Other events are acknowledged and left alone.
  if (!PAID_EVENTS.has(event.data.type)) return new NextResponse(null, { status: 200 });

  // The twelve-week bridge, paid on the website.
  const bridge = await handleBridgePaid(event.data.id, event.data.type, event.data.data.object);
  if (bridge) return new NextResponse(null, { status: bridge === "retry" ? 500 : 200 });

  // A card saved for the cancellation fee: no money moves.
  const saved = await handleCardSaved(event.data.data.object);
  if (saved) return new NextResponse(null, { status: saved === "retry" ? 500 : 200 });

  // Only our own payments are handled: a repeat request or a blood test order. Anything else on the
  // clinic's Stripe account (GoHighLevel invoices, for example) is acknowledged and left alone, so
  // Stripe never retries it.
  const session = sessionSchema.safeParse(event.data.data.object);
  if (!session.success) return new NextResponse(null, { status: 200 });
  const s = session.data;
  // A payment request from a patient's Billing tab.
  const parsedCharge = z.uuid().safeParse(s.metadata?.patient_charge_id);
  if (parsedCharge.success) return handleChargePaid(event.data.id, event.data.type, s, parsedCharge.data);
  // A payment link's own metadata may not be copied to its session: find the request by the link.
  if (s.payment_link && /^plink_[A-Za-z0-9]{1,250}$/.test(s.payment_link)) {
    const byLink = await pendingAdmin(createAdminClient()).from("patient_charges").select("id").eq("payment_link_id", s.payment_link).maybeSingle();
    if (byLink.error) return new NextResponse(null, { status: 500 });
    if (byLink.data) return handleChargePaid(event.data.id, event.data.type, s, byLink.data.id);
  }
  const parsedId = z.uuid().safeParse(s.metadata?.repeat_request_id);
  const parsedOrder = z.uuid().safeParse(s.metadata?.lab_order_id);
  if (!parsedId.success && !parsedOrder.success) return new NextResponse(null, { status: 200 });
  const orderId = parsedOrder.success ? parsedOrder.data : null;
  const requestId = parsedId.success ? parsedId.data : null;
  // Paid by bank transfer or similar: Stripe sends async_payment_succeeded later.
  if (s.payment_status !== "paid" || s.currency !== "gbp" || s.amount_total === null) {
    return new NextResponse(null, { status: 200 });
  }

  const admin = createAdminClient();
  const stored = await admin
    .from("webhook_events")
    .insert({
      source: "stripe",
      external_event_id: event.data.id,
      event_type: event.data.type,
      payload: orderId
        ? { session: s.id, lab_order_id: orderId, amount_total: s.amount_total }
        : { session: s.id, repeat_request_id: requestId, amount_total: s.amount_total },
    })
    .select("id")
    .single();
  let eventRowId: string;
  if (stored.error) {
    if (stored.error.code !== "23505") return new NextResponse(null, { status: 500 });
    // Already stored: Stripe is retrying. Done before means nothing to do; otherwise the first
    // attempt stopped part-way, so finish it (recording the payment is safe to repeat).
    const existing = await admin
      .from("webhook_events")
      .select("id, status")
      .eq("source", "stripe")
      .eq("external_event_id", event.data.id)
      .maybeSingle();
    if (existing.error || !existing.data) return new NextResponse(null, { status: 500 });
    if (existing.data.status !== "received") return new NextResponse(null, { status: 200 });
    eventRowId = existing.data.id;
  } else {
    eventRowId = stored.data.id;
  }

  if (orderId) {
    const paidOrder = await admin.rpc("mark_lab_order_paid", {
      _order: orderId,
      _session: s.id,
      _payment_intent: s.payment_intent ?? "",
      _amount: s.amount_total,
    });
    if (paidOrder.error) {
      // A wrong amount, or an order cancelled before payment, cannot be fixed by retrying.
      if (paidOrder.error.code !== "22023") return new NextResponse(null, { status: 500 });
      await markFailed(admin, eventRowId, "The payment could not be applied: a wrong amount, or an order already cancelled. Check and refund it in Stripe.");
      console.error("Stripe payment not recorded: wrong amount or a cancelled order.");
      return new NextResponse(null, { status: 200 });
    }
    if (!paidOrder.data) {
      const existingOrder = await admin.from("lab_orders").select("stripe_checkout_id").eq("id", orderId).maybeSingle();
      if (existingOrder.error) return new NextResponse(null, { status: 500 });
      if (existingOrder.data?.stripe_checkout_id !== s.id) {
        await markFailed(admin, eventRowId, "A second payment, or a payment for an order that was not found. Refund it in Stripe.");
        console.error("Stripe payment not recorded: the order was already paid or not found.");
        return new NextResponse(null, { status: 200 });
      }
    }
    await admin.from("webhook_events").update({ status: "processed", processed_at: new Date().toISOString() }).eq("id", eventRowId);
    if (paidOrder.data) {
      // After the reply, so a slow lab never holds up Stripe. The daily job sends any that are missed.
      after(() => sendTdlOrder(orderId));
      await announceOrderPaid(orderId);
    }
    return new NextResponse(null, { status: 200 });
  }
  if (!requestId) return new NextResponse(null, { status: 200 });

  const paid = await admin.rpc("mark_repeat_request_paid", {
    _request: requestId,
    _session: s.id,
    _payment_intent: s.payment_intent ?? "",
    _amount: s.amount_total,
  });
  if (paid.error) {
    // A wrong amount, or a request declined before payment, cannot be fixed by retrying: store it
    // for the team and stop Stripe retrying.
    // Anything else (a dropped connection) answers 500, so Stripe tries again and nothing is lost.
    if (paid.error.code !== "22023") return new NextResponse(null, { status: 500 });
    await markFailed(admin, eventRowId, "The payment could not be applied: a wrong amount, or a request already declined. Check and refund it in Stripe.");
    console.error("Stripe payment not recorded: wrong amount or a declined request.");
    return new NextResponse(null, { status: 200 });
  }
  if (!paid.data) {
    // Not newly paid: Stripe repeating this very payment is fine; anything else is a second payment
    // (two payment pages) or a request that is gone, which the team must refund by hand.
    const existing = await admin.from("repeat_requests").select("stripe_checkout_session_id").eq("id", requestId).maybeSingle();
    if (existing.error) return new NextResponse(null, { status: 500 });
    if (existing.data?.stripe_checkout_session_id !== s.id) {
      await markFailed(admin, eventRowId, "A second payment, or a payment for a request that was not found. Refund it in Stripe.");
      console.error("Stripe payment not recorded: the request was already paid or not found.");
      return new NextResponse(null, { status: 200 });
    }
  }
  await admin.from("webhook_events").update({ status: "processed", processed_at: new Date().toISOString() }).eq("id", eventRowId);
  if (paid.data) await announceRequest(requestId, { paid: true });
  return new NextResponse(null, { status: 200 });
}
