import { type NextRequest } from "next/server";

import { allowAuthAttempt } from "@/lib/auth/throttle";
import { isGhlConfigured } from "@/lib/env";
import { json, staffFromOwnPage } from "@/lib/http/clinic-route";
import { checkEmailDirections, continueImport, mirrorRecent } from "@/lib/patient-messages/sync";

// A first fetch of a busy inbox can take most of a minute.
export const maxDuration = 60;

/**
 * Keeps Clinic Hub in step with GoHighLevel while the team is using it: every contact whose
 * conversation changed in GoHighLevel is fetched, so messages sent from GoHighLevel itself, and on
 * every channel, appear too. Then it carries the full history import a step further, until GoHighLevel's
 * oldest conversation is here. The answer says nothing of what arrived: a count would tell someone about a
 * message they may not read.
 */
export async function POST(request: NextRequest) {
  const user = await staffFromOwnPage(request);
  if (!("id" in user)) return user;
  if (!isGhlConfigured() || !(await allowAuthAttempt("ghl-inbox", user.email))) return json({ ok: false });
  try {
    await mirrorRecent({ budgetMs: 20_000 });
    // Emails once stored the wrong way round are put right, a few at a time.
    await checkEmailDirections(12_000);
    // Then the full history carries on by itself, a little each time, until it is all here.
    await continueImport(15_000);
    return json({ ok: true });
  } catch {
    return json({ ok: false });
  }
}
