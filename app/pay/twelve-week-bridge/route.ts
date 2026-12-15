import { NextResponse } from "next/server";

import { allowAuthAttempt } from "@/lib/auth/throttle";
import { isStripeConfigured } from "@/lib/env";
import { createBridgeCheckout, websiteUrl } from "@/lib/offers/bridge";

export const dynamic = "force-dynamic";

/**
 * The website's "Start your 12 weeks" button: makes a fresh Stripe payment page for the twelve-week
 * bridge and sends the visitor to it. Public and signed-out; limited to a few pages a visitor an hour.
 * If Stripe cannot be reached, the visitor goes back to the page's contact strip instead.
 */
export async function GET() {
  const fallback = `${websiteUrl()}/twelve-week-bridge/#enquiry`;
  if (!isStripeConfigured()) return NextResponse.redirect(fallback, 303);
  if (!(await allowAuthAttempt("public-checkout", "anonymous"))) return NextResponse.redirect(fallback, 303);
  try {
    return NextResponse.redirect(await createBridgeCheckout(), 303);
  } catch {
    console.error("The twelve-week bridge payment page could not be made.");
    return NextResponse.redirect(fallback, 303);
  }
}
