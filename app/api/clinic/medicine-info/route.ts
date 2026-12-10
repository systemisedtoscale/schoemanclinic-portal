import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { getMedicineInfo } from "@/lib/medicines/info";

const nameSchema = z.string().trim().min(3).max(120);

/**
 * The information box beside a medicine being added. A plain request rather than a server action,
 * so a slow answer from the NHS never holds up saving the medicine (server actions run one at a
 * time). Doctors only, as only they add medicines, and only from Clinic Hub's own pages.
 */
export async function GET(request: NextRequest) {
  const none = () => NextResponse.json(null, { headers: { "Cache-Control": "no-store" } });
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return new NextResponse(null, { status: 404 });
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.includes("doctor")) return new NextResponse(null, { status: 404 });
  const parsed = nameSchema.safeParse(request.nextUrl.searchParams.get("name") ?? "");
  if (!parsed.success) return none();
  // A limit per account, so one session cannot use up the clinic's NHS quota for everyone.
  if (!(await allowAuthAttempt("medicine-info", user.email))) return none();
  return NextResponse.json(await getMedicineInfo(parsed.data), { headers: { "Cache-Control": "no-store" } });
}
