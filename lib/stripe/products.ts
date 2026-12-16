import "server-only";

import { z } from "zod";

import { getStripeEnv } from "@/lib/env";

/**
 * The clinic's products and prices, kept in its own Stripe account and managed from Clinic Hub's
 * Products page (Dr Schoeman, 15 and 16 December 2026), and the payment link for one request. Stripe is told our request id, the price and nothing about
 * the patient: its page shows the product name and takes the card.
 */

const API = "https://api.stripe.com/v1";
const headers = (extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${getStripeEnv().STRIPE_SECRET_KEY}`, "Stripe-Version": "2024-06-20", ...extra });

export type StripeProduct = { productId: string; priceId: string; name: string; description: string | null; amountPence: number };

const priceSchema = z.object({
  id: z.string().startsWith("price_"),
  active: z.boolean(),
  currency: z.string(),
  type: z.string(),
  unit_amount: z.number().int().nullable(),
  product: z.union([z.string(), z.object({ id: z.string(), name: z.string(), active: z.boolean(), description: z.string().nullable().optional(), default_price: z.union([z.string(), z.null()]).optional() })]),
});

function toProduct(raw: unknown): StripeProduct | null {
  const p = priceSchema.safeParse(raw);
  if (!p.success) return null;
  const price = p.data;
  if (!price.active || price.currency !== "gbp" || price.type !== "one_time" || price.unit_amount === null || price.unit_amount < 50) return null;
  if (typeof price.product === "string" || !price.product.active) return null;
  // A product's current price is its default; older prices left active by hand are not offered twice.
  if (price.product.default_price && price.product.default_price !== price.id) return null;
  return { productId: price.product.id, priceId: price.id, name: price.product.name.slice(0, 200), description: price.product.description ?? null, amountPence: price.unit_amount };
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

// Managing the catalogue from Clinic Hub ---------------------------------------------------------

async function post(path: string, body: URLSearchParams, idempotencyKey?: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers: headers({ "Content-Type": "application/x-www-form-urlencoded", ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) }),
    body,
    cache: "no-store",
  });
  // The status only: Stripe's message can name the key's missing permission, which the caller explains.
  if (!response.ok) throw new StripeRefused(response.status);
  return (await response.json()) as Record<string, unknown>;
}

export class StripeRefused extends Error {
  constructor(readonly status: number) {
    super(`Stripe refused (${status}).`);
  }
}

const ID = /^(prod|price|plink)_[A-Za-z0-9]{1,250}$/;
function checkId(id: string) {
  if (!ID.test(id)) throw new Error("Not a Stripe id.");
}

/** A new product with its one-off price in pounds. Returns the product and price ids. */
export async function createStripeProduct(input: { name: string; description: string | null; amountPence: number; key: string }): Promise<{ productId: string; priceId: string }> {
  const body = new URLSearchParams({ name: input.name, "default_price_data[currency]": "gbp", "default_price_data[unit_amount]": String(input.amountPence) });
  if (input.description) body.set("description", input.description);
  const data = await post("/products", body, `product-${input.key}`);
  const productId = typeof data.id === "string" ? data.id : "";
  const priceId = typeof data.default_price === "string" ? data.default_price : "";
  if (!productId.startsWith("prod_") || !priceId.startsWith("price_")) throw new Error("Stripe sent back an unexpected product.");
  return { productId, priceId };
}

/** Renames a product or changes its description. */
export async function updateStripeProduct(input: { productId: string; name: string; description: string | null }): Promise<void> {
  checkId(input.productId);
  await post(`/products/${input.productId}`, new URLSearchParams({ name: input.name, description: input.description ?? "" }));
}

/**
 * A new price for a product (Stripe never changes a price in place): the new one becomes the product's
 * default and the old one is switched off. Payment links already sent keep the price they were sent with.
 */
export async function repriceStripeProduct(input: { productId: string; oldPriceId: string; amountPence: number; key: string }): Promise<string> {
  checkId(input.productId);
  checkId(input.oldPriceId);
  const price = await post("/prices", new URLSearchParams({ product: input.productId, currency: "gbp", unit_amount: String(input.amountPence) }), `price-${input.key}`);
  const priceId = typeof price.id === "string" ? price.id : "";
  if (!priceId.startsWith("price_")) throw new Error("Stripe sent back an unexpected price.");
  await post(`/products/${input.productId}`, new URLSearchParams({ default_price: priceId }));
  await post(`/prices/${input.oldPriceId}`, new URLSearchParams({ active: "false" }));
  return priceId;
}

/** Archives a product: it leaves the catalogue and the Billing tab. Stripe keeps it, and its past payments. */
export async function archiveStripeProduct(productId: string): Promise<void> {
  checkId(productId);
  await post(`/products/${productId}`, new URLSearchParams({ active: "false" }));
}

/**
 * A payment link for one request that never expires: it takes one payment, then closes. The link is
 * tagged with our request id only, so Stripe knows nothing about the patient but what they type.
 */
export async function createChargePaymentLink(input: { chargeId: string; priceId: string; successUrl: string }): Promise<{ id: string; url: string }> {
  checkId(input.priceId);
  const data = await post(
    "/payment_links",
    new URLSearchParams({
      "line_items[0][price]": input.priceId,
      "line_items[0][quantity]": "1",
      "metadata[patient_charge_id]": input.chargeId,
      "payment_intent_data[metadata][patient_charge_id]": input.chargeId,
      "restrictions[completed_sessions][limit]": "1",
      "after_completion[type]": "redirect",
      "after_completion[redirect][url]": input.successUrl,
    }),
    `patient-charge-link-${input.chargeId}`,
  );
  const id = typeof data.id === "string" ? data.id : "";
  const url = typeof data.url === "string" ? data.url : "";
  if (!id.startsWith("plink_") || !url.startsWith("https://buy.stripe.com/")) throw new Error("Stripe sent back an unexpected payment link.");
  return { id, url };
}

/** Switches a payment link off, so it can no longer be paid. */
export async function deactivatePaymentLink(linkId: string): Promise<boolean> {
  checkId(linkId);
  try {
    await post(`/payment_links/${linkId}`, new URLSearchParams({ active: "false" }));
    return true;
  } catch {
    return false;
  }
}
