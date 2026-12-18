import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { getGarminPushSecret, getWearableProviderEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";
import { londonDay } from "@/lib/wearables/providers/types";
import { mapGarminPush } from "@/lib/wearables/providers/garmin";

// Garmin pushes a batch of summaries for many users at once; a larger body is refused unread.
const MAX_BYTES = 2_000_000;
// More Garmin users than this in one push is not a real batch for one clinic: refused before any work.
const MAX_USERS = 500;

export const maxDuration = 60;

function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Garmin sends a patient's daily summaries here when their watch syncs (set as the push address in
 * Garmin's endpoint configuration, with `?key=<GARMIN_PUSH_SECRET>`). Garmin does not sign its pushes, so
 * the secret is the check; without it everything is refused. Figures are stored only for a Garmin id that
 * is linked to a patient who still agrees to wearables; anything else is dropped. A deregistration or a
 * withdrawn Health permission removes the link. Garmin is answered 200 once the body is read, so it does
 * not resend a batch because one patient's figures failed.
 */
export async function POST(request: NextRequest) {
  const secret = getGarminPushSecret();
  if (!secret || !getWearableProviderEnv("garmin")) return new NextResponse(null, { status: 404 });
  if (!sameValue(request.nextUrl.searchParams.get("key") ?? "", secret)) return new NextResponse(null, { status: 401 });

  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BYTES) return new NextResponse(null, { status: 413 });
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BYTES) return new NextResponse(null, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  const { readings, withdrawn } = mapGarminPush(body);
  if (readings.size + withdrawn.size > MAX_USERS) return new NextResponse(null, { status: 413 });
  const admin = pendingAdmin(createAdminClient());
  // A database failure is answered 503 so Garmin sends the batch again; storing a figure twice is harmless.
  let failed = false;

  for (const user of withdrawn) {
    const dropped = await admin.rpc("drop_wearable_for_external", { _provider: "garmin", _external: user });
    if (dropped.error) failed = true;
  }

  const today = londonDay(new Date());
  for (const [user, rows] of readings) {
    if (withdrawn.has(user)) continue;
    const link = await admin.rpc("wearable_link_for_external", { _provider: "garmin", _external: user });
    if (link.error) {
      failed = true;
      continue;
    }
    const found = link.data?.[0];
    if (!found) continue;
    let ok = true;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map((r) => ({ metric: r.metric, value: r.value, measured_on: r.measuredOn }));
      const stored = await admin.rpc("upsert_wearable_readings", { _patient: found.patient_id, _provider: "garmin", _rows: chunk });
      if (stored.error) ok = false;
    }
    // Nothing from Garmin is written to the log, only that a store failed.
    if (!ok) failed = true;
    else {
      const done = await admin.rpc("record_wearable_sync", { _connection: found.connection_id, _through: today, _error: null as unknown as string, _needs_reconnect: false });
      if (done.error) console.error("A Garmin sync result was not recorded.");
    }
  }
  // Nothing from Garmin is written to the log, only that a step failed.
  if (failed) {
    console.error("A Garmin push was not fully stored; Garmin is asked to send it again.");
    return new NextResponse(null, { status: 503 });
  }
  return new NextResponse(null, { status: 200 });
}
