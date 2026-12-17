import "server-only";

import { z } from "zod";

import { londonInstant, todayInLondon } from "@/lib/calendar/time";
import { sendEmail } from "@/lib/email/send";
import { bridgePurchaseEmail } from "@/lib/email/templates/app";
import { getSiteUrl, isGhlConfigured } from "@/lib/env";
import { formatMoney } from "@/lib/format";
import { addContactTags, addContactTask, findContact, upsertContact } from "@/lib/ghl/client";
import { LAB_ALERT_TO_DEFAULT } from "@/lib/labs/constants";
import { BRIDGE_OFFER, BRIDGE_PAID_TAG, BRIDGE_PRICE_PENCE } from "@/lib/offers/bridge";
import { createAdminClient } from "@/lib/supabase/admin";

const sessionSchema = z.object({
  id: z.string().max(255),
  payment_status: z.string(),
  amount_total: z.number().int().nullable(),
  currency: z.string().nullable(),
  metadata: z.object({ offer: z.literal(BRIDGE_OFFER) }),
  customer_details: z
    .object({ name: z.string().max(200).nullable().optional(), email: z.string().max(254).nullable().optional(), phone: z.string().max(40).nullable().optional() })
    .nullable()
    .optional(),
});

function tomorrow(): string {
  const [y, m, d] = todayInLondon().split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
}

/**
 * A twelve-week bridge was paid on the website. Recorded once by the event's id; then PAs and admins are
 * told in Clinic Hub, the clinic inbox gets the payer's contact details, and a "book the initial audit"
 * task goes on their GoHighLevel contact (made from what they typed on Stripe's page). Null when the
 * event is about something else. A failed notice or task is logged and never makes Stripe retry.
 */
export async function handleBridgePaid(eventId: string, eventType: string, object: unknown): Promise<"done" | "retry" | null> {
  const parsed = sessionSchema.safeParse(object);
  if (!parsed.success) return null;
  const s = parsed.data;
  if (s.payment_status !== "paid" || s.currency !== "gbp" || s.amount_total === null) return "done";

  const admin = createAdminClient();
  const stored = await admin
    .from("webhook_events")
    .insert({ source: "stripe", external_event_id: eventId, event_type: eventType, payload: { session: s.id, offer: BRIDGE_OFFER, amount_total: s.amount_total } })
    .select("id")
    .single();
  let rowId: string;
  if (stored.error) {
    if (stored.error.code !== "23505") return "retry";
    // Stripe is retrying: finish an attempt that stopped part-way, so a payment is never left untold (S-491).
    const existing = await admin.from("webhook_events").select("id, status").eq("source", "stripe").eq("external_event_id", eventId).maybeSingle();
    if (existing.error || !existing.data) return "retry";
    if (existing.data.status !== "received") return "done";
    rowId = existing.data.id;
  } else rowId = stored.data.id;

  const name = s.customer_details?.name?.trim() || "Someone";
  const email = s.customer_details?.email?.trim() || null;
  const phone = s.customer_details?.phone?.trim() || null;
  const amount = formatMoney(s.amount_total);
  // A wrong amount is not a booking to arrange: the team checks it in Stripe instead (S-493).
  const wrongAmount = s.amount_total !== BRIDGE_PRICE_PENCE;

  try {
    const roles = await admin.from("user_roles").select("user_id").in("role", ["pa", "admin"]);
    const people = [...new Set((roles.data ?? []).map((r) => r.user_id))];
    if (people.length) {
      const { error } = await admin.from("notifications").insert(
        people.map((userId) => ({
          user_id: userId,
          topic: "payments" as const,
          title: wrongAmount ? "Twelve-week bridge paid with an unexpected amount" : "Twelve-week bridge paid",
          body: wrongAmount
            ? `${name} paid ${amount} on the website, not the programme's price. Check it in Stripe before booking.`
            : `${name} paid ${amount} on the website. Book their initial audit with Cécile within one working day.`,
          link: "/clinic/overview",
        })),
      );
      if (error) console.error("Twelve-week bridge notice not sent.");
    }
  } catch {
    console.error("Twelve-week bridge notice not sent.");
  }
  try {
    await sendEmail({ to: process.env.LAB_ALERT_TO || LAB_ALERT_TO_DEFAULT, ...bridgePurchaseEmail({ siteUrl: getSiteUrl(), name, email, phone, amount }), idempotencyKey: `bridge-paid-${s.id}` });
  } catch {
    console.error("Twelve-week bridge email not sent.");
  }
  if (!wrongAmount && isGhlConfigured() && (email || phone)) {
    try {
      // An existing contact (perhaps a patient) is never renamed or given a new phone from what was typed
      // on Stripe's page: the task goes on it as it is. A new contact is made only when none matches (S-490).
      // Matched by email, or new: this is the payer, so the welcome workflow may start. Matched by phone
      // alone (an unverified number, perhaps a shared one): only the task, so a PA confirms who paid (S-506).
      const byEmail = email ? await findContact({ email }) : null;
      const byPhone = byEmail ? null : await findContact({ phone });
      const [firstName, ...rest] = name.split(/\s+/);
      const contactId = byEmail ?? byPhone ?? (await upsertContact({ firstName: firstName ?? name, lastName: rest.join(" "), email, phone }));
      const confirmedPayer = !byPhone;
      await addContactTask(contactId, { title: confirmedPayer ? "Book the initial audit with Cécile (twelve-week bridge, paid on the website)" : "Twelve-week bridge paid by someone using this phone number: confirm who paid, then add the tag twelve-week-bridge-paid to send them the booking link", dueDate: londonInstant(tomorrow(), "10:00") }).catch(() => {
        console.error("Twelve-week bridge task not added to GoHighLevel.");
      });
      // Starts the clinic's "Twelve-week bridge: paid" workflow in GoHighLevel: the welcome WhatsApp and
      // email with the link to book the initial audit, and a reminder if nothing is booked. A Stripe retry
      // adds the same tag again, which does not start the workflow twice.
      if (confirmedPayer) await addContactTags(contactId, [BRIDGE_PAID_TAG]);
    } catch {
      console.error("Twelve-week bridge contact not tagged in GoHighLevel.");
    }
  }
  await admin
    .from("webhook_events")
    .update(wrongAmount ? { status: "failed", error: "The twelve-week bridge was paid with an unexpected amount. Check it in Stripe.", processed_at: new Date().toISOString() } : { status: "processed", processed_at: new Date().toISOString() })
    .eq("id", rowId);
  return "done";
}
