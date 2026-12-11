import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { allowAuthAttempt } from "@/lib/auth/throttle";
import { json, staffFromOwnPage } from "@/lib/http/clinic-route";
import { isPushEndpoint } from "@/lib/push/hosts";
import { pendingClient } from "@/lib/supabase/pending";

const body = z.object({ endpoint: z.string().max(1000).refine(isPushEndpoint) });

/** A team member's device asks for push notifications (POST) or stops them (DELETE). Their own only. */
export async function POST(request: NextRequest) {
  const user = await staffFromOwnPage(request);
  if (user instanceof NextResponse) return user;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "That device cannot receive notifications." }, 400);
  if (!(await allowAuthAttempt("push", user.email))) return json({ error: "Too many at once. Please try again later." }, 429);
  const client = await pendingClient();
  // Already registered (by this person) is fine; another person's device address is refused by the unique key.
  const existing = await client.from("push_subscriptions").select("id").eq("endpoint", parsed.data.endpoint).maybeSingle();
  if (existing.data) return json({ ok: true });
  const { error } = await client.from("push_subscriptions").insert({ endpoint: parsed.data.endpoint });
  if (error) return json({ error: "Notifications could not be turned on." }, 400);
  return json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const user = await staffFromOwnPage(request);
  if (user instanceof NextResponse) return user;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ ok: true });
  await (await pendingClient()).from("push_subscriptions").delete().eq("endpoint", parsed.data.endpoint);
  return json({ ok: true });
}
