import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { sendTomorrowLists } from "@/lib/booking/clinician-day";
import { revokeLeaverTokens } from "@/lib/calendar/leavers";
import { runNightly } from "@/lib/intelligence/nightly";
import { collectTdlResults } from "@/lib/labs/tdl-feed";
import { syncGhlContacts } from "@/lib/contacts/sync";

// The nightly look at what is new needs most of the minute this plan allows.
export const maxDuration = 60;

function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Run daily at 6pm (UTC) by Vercel Cron (vercel.json), which sends "Bearer CRON_SECRET". Withdraws at
 * Google the calendar access of team members who were switched off, sends each clinician tomorrow's
 * list, then takes the nightly look at what is
 * new: flags on records, research figures, and overnight reviews and the weekly digest when switched
 * on (lib/intelligence/nightly.ts). Two jobs in one, to stay within the plan's number of cron jobs.
 * Without CRON_SECRET it does nothing.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return new NextResponse(null, { status: 404 });
  if (!sameValue(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return new NextResponse(null, { status: 401 });
  const start = Date.now();
  let google: unknown;
  try {
    google = await revokeLeaverTokens();
  } catch {
    console.error("Google revocation run failed.");
    google = "failed";
  }
  // The evening before: each clinician's list for tomorrow.
  const tomorrow = await sendTomorrowLists().catch(() => {
    console.error("Clinicians' lists for tomorrow not sent.");
    return "failed";
  });
  // The day's TDL results, so a doctor sees them first thing (also collected at 9am).
  const tdlResults = await collectTdlResults(8_000).catch(() => null);
  // Professional contacts tagged in GoHighLevel (pharmacy, specialist, doctor, gp, lab).
  const contacts = await syncGhlContacts(6_000).catch(() => 0);
  const nightly = await runNightly(start);
  // A failed withdrawal of a leaver's access must show as a failed run.
  return NextResponse.json({ google, tomorrow, nightly, tdlResults, contacts }, { status: google === "failed" ? 500 : 200 });
}
