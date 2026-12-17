import "server-only";

import { getStripeEnv } from "@/lib/env";

/**
 * The twelve-week bridge, sold from the website (Dr Schoeman, 15 December 2026): £445 for twelve weeks
 * of coaching with Cécile Vallée. The website's "Start your 12 weeks" buttons open /pay/twelve-week-bridge,
 * which makes a fresh Stripe payment page with this price, so no product or extra permission is needed in
 * Stripe. The payer types their own name, email and phone on Stripe's page; nothing is sent to Stripe
 * from here but the price and our tag.
 */
export const BRIDGE_OFFER = "twelve-week-bridge";
export const BRIDGE_PRICE_PENCE = 44_500;
export const BRIDGE_NAME = "The twelve-week bridge";

/** The public website, where Stripe returns to. PUBLIC_WEBSITE_URL overrides it (for the site before the domain moves). */
export function websiteUrl(): string {
  const raw = process.env.PUBLIC_WEBSITE_URL;
  try {
    if (raw) {
      const url = new URL(raw);
      if (url.protocol === "https:") return url.origin;
    }
  } catch {
    // Fall through to the clinic's own domain.
  }
  return "https://theschoemanclinic.com";
}

/** A Stripe payment page for the twelve-week bridge, open for 30 minutes. */
export async function createBridgeCheckout(): Promise<string> {
  const site = websiteUrl();
  const body = new URLSearchParams({
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "gbp",
    "line_items[0][price_data][unit_amount]": String(BRIDGE_PRICE_PENCE),
    "line_items[0][price_data][product_data][name]": BRIDGE_NAME,
    "line_items[0][price_data][product_data][description]": "Twelve weeks of one-to-one health coaching with Cécile Vallée",
    "metadata[offer]": BRIDGE_OFFER,
    "payment_intent_data[metadata][offer]": BRIDGE_OFFER,
    "phone_number_collection[enabled]": "true",
    customer_creation: "always",
    success_url: `${site}/twelve-week-bridge/thank-you/`,
    cancel_url: `${site}/twelve-week-bridge/`,
    expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
  });
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${getStripeEnv().STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded", "Stripe-Version": "2024-06-20" },
    body,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Stripe refused the payment page (${response.status}).`);
  const data = (await response.json()) as { url?: unknown };
  if (typeof data.url !== "string" || !data.url.startsWith("https://checkout.stripe.com/")) throw new Error("Stripe sent back an unexpected payment page.");
  return data.url;
}

/** The GoHighLevel tag a twelve-week bridge payer gets; it starts the clinic's welcome workflow there. */
export const BRIDGE_PAID_TAG = "twelve-week-bridge-paid";
