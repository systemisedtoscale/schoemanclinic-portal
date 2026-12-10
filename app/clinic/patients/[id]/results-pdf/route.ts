import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { fromClinicHub, resultsPdfResponse } from "@/lib/results/export-response";

/** A patient's reviewed results as a branded PDF, for doctors: one report (?report=) or all of them. Logged first. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { id } = await params;
  if (!fromClinicHub(request)) return notFound();
  const report = request.nextUrl.searchParams.get("report");
  if (!z.uuid().safeParse(id).success || (report !== null && !z.uuid().safeParse(report).success)) return notFound();
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.includes("doctor")) return notFound();
  return resultsPdfResponse({ patientId: id, reportId: report ?? undefined, audience: "clinic", exportedBy: user.fullName });
}
