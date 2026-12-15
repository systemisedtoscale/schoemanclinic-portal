import { NextResponse } from "next/server";

import { allowAuthAttempt } from "@/lib/auth/throttle";
import { isStripeConfigured, stripeConfigProblems } from "@/lib/env";
import { createBridgeCheckout, websiteUrl } from "@/lib/offers/bridge";

export const dynamic = "force-dynamic";

/**
 * The website's "Start your 12 weeks" button: makes a fresh Stripe payment page for the twelve-week
 * bridge and sends the visitor to it. Public and signed-out; limited to a few pages a visitor an hour.
 * If Stripe cannot be reached, the visitor goes back to the page's contact strip instead.
 */
export async function GET() {
  const fallback = `${websiteUrl()}/twelve-week-bridge/#enquiry`;
  if (!isStripeConfigured()) {
    console.error(`Twelve-week bridge: Stripe settings missing or malformed (${stripeConfigProblems().join(", ")}).`);
    return NextResponse.redirect(fallback, 303);
  }
  if (!(await allowAuthAttempt("public-checkout", "anonymous"))) {
    console.error("Twelve-week bridge: visitor limit reached.");
    return NextResponse.redirect(fallback, 303);
  }
  try {
    return NextResponse.redirect(await createBridgeCheckout(), 303);
  } catch (e) {
    // Stripe's status code only (for example 403 when the key lacks a permission), never the key or the body.
    console.error(`Twelve-week bridge: Stripe refused the payment page (${e instanceof Error ? e.message : "unknown"}).`);
    return NextResponse.redirect(fallback, 303);
  }
}
