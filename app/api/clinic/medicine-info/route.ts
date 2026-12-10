import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { allowAuthAttempt } from "@/lib/auth/throttle";
import { json, staffFromOwnPage } from "@/lib/http/clinic-route";
import { getMedicineInfo } from "@/lib/medicines/info";

const nameSchema = z.string().trim().min(3).max(120);

/**
 * The information box beside a medicine being added. A route handler rather than a server action, so
 * a slow answer from the NHS never holds up saving the medicine. Doctors only, as only they add
 * medicines, and only from Clinic Hub's own pages.
 */
export async function POST(request: NextRequest) {
  const user = await staffFromOwnPage(request);
  if (user instanceof NextResponse) return user;
  if (!user.roles.includes("doctor")) return json({ error: "Not allowed." }, 403);
  // The name travels in the body, so it never lands in request logs as part of an address.
  const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
  const parsed = nameSchema.safeParse(body?.name ?? "");
  if (!parsed.success) return json(null);
  // A limit per account, so one session cannot use up the clinic's NHS quota for everyone.
  if (!(await allowAuthAttempt("medicine-info", user.email))) return json({ error: "Too many look-ups." }, 429);
  return json(await getMedicineInfo(parsed.data));
}
