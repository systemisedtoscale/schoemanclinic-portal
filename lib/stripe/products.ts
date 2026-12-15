import "server-only";

import { z } from "zod";

import { getStripeEnv } from "@/lib/env";

/**
 * The clinic's products and prices, kept in its own Stripe account (Dr Schoeman, 15 December 2026),
 * and the payment page for one request. Stripe is told our request id, the price and nothing about
 * the patient: its page shows the product name and takes the card.
 */

const API = "https://api.stripe.com/v1";
const headers = (extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${getStripeEnv().STRIPE_SECRET_KEY}`, "Stripe-Version": "2024-06-20", ...extra });

export type StripeProduct = { priceId: string; name: string; amountPence: number };

const priceSchema = z.object({
  id: z.string().startsWith("price_"),
  active: z.boolean(),
  currency: z.string(),
  type: z.string(),
  unit_amount: z.number().int().nullable(),
  product: z.union([z.string(), z.object({ id: z.string(), name: z.string(), active: z.boolean() })]),
});

function toProduct(raw: unknown): StripeProduct | null {
  const p = priceSchema.safeParse(raw);
  if (!p.success) return null;
  const price = p.data;
  if (!price.active || price.currency !== "gbp" || price.type !== "one_time" || price.unit_amount === null || price.unit_amount < 50) return null;
  if (typeof price.product === "string" || !price.product.active) return null;
  return { priceId: price.id, name: price.product.name.slice(0, 200), amountPence: price.unit_amount };
}

/** Active one-off prices in pounds, with their product's name, A to Z. Needs the key's read access to products and prices. */
export async function listStripeProducts(): Promise<StripeProduct[]> {
  const out: StripeProduct[] = [];
  let after: string | null = null;
  for (let page = 0; page < 5; page += 1) {
    const query = new URLSearchParams({ active: "true", type: "one_time", limit: "100", "expand[]": "data.product" });
    if (after) query.set("starting_after", after);
    const response = await fetch(`${API}/prices?${query}`, { headers: headers(), cache: "no-store" });
    if (!response.ok) throw new Error(`Stripe refused the product list (${response.status}).`);
    const data = (await response.json()) as { data?: unknown[]; has_more?: boolean };
    const rows = Array.isArray(data.data) ? data.data : [];
    for (const raw of rows) {
      const product = toProduct(raw);
      if (product) out.push(product);
    }
    if (!data.has_more || rows.length === 0) break;
    after = (rows[rows.length - 1] as { id?: string }).id ?? null;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
}

/** One price, read from Stripe itself, so the amount charged is Stripe's and never the form's. */
export async function getStripeProduct(priceId: string): Promise<StripeProduct | null> {
  if (!/^price_[A-Za-z0-9]{1,200}$/.test(priceId)) return null;
  const response = await fetch(`${API}/prices/${encodeURIComponent(priceId)}?${new URLSearchParams({ "expand[]": "product" })}`, { headers: headers(), cache: "no-store" });
  if (!response.ok) return null;
  return toProduct(await response.json());
}

/** Stripe's payment page for one request, open for 24 hours. The key is the request's id, so a retry gives the same page. */
export async function createChargeCheckout(input: { chargeId: string; priceId: string; successUrl: string; cancelUrl: string }): Promise<{ id: string; url: string; expiresAt: string }> {
  const expires = Math.floor(Date.now() / 1000) + 23 * 3600 + 55 * 60;
  const body = new URLSearchParams({
    mode: "payment",
    "line_items[0][price]": input.priceId,
    "line_items[0][quantity]": "1",
    client_reference_id: input.chargeId,
    "metadata[patient_charge_id]": input.chargeId,
    "payment_intent_data[metadata][patient_charge_id]": input.chargeId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    expires_at: String(expires),
  });
  const response = await fetch(`${API}/checkout/sessions`, {
    method: "POST",
    headers: headers({ "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `patient-charge-${input.chargeId}` }),
    body,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Stripe refused the payment page (${response.status}).`);
  const data = (await response.json()) as { id?: unknown; url?: unknown };
  if (typeof data.id !== "string" || !data.id.startsWith("cs_") || typeof data.url !== "string" || !data.url.startsWith("https://checkout.stripe.com/")) {
    throw new Error("Stripe sent back an unexpected payment page.");
  }
  return { id: data.id, url: data.url, expiresAt: new Date(expires * 1000).toISOString() };
}

/** Closes a payment page that was cancelled, so it can no longer be paid. True when closed or already closed. */
export async function expireChargeCheckout(sessionId: string): Promise<boolean> {
  if (!/^cs_[A-Za-z0-9_]{1,250}$/.test(sessionId)) return false;
  const response = await fetch(`${API}/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, { method: "POST", headers: headers(), cache: "no-store" });
  if (response.ok) return true;
  // Already expired or completed: Stripe answers 400; a completed one is then paid and the webhook records it.
  return response.status === 400;
}
