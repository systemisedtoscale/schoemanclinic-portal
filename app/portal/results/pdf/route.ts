import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { getPortalPatientId } from "@/lib/data/education";
import { fromClinicHub, resultsPdfResponse } from "@/lib/results/export-response";

/** The portal patient's released results as a branded PDF, for example to send to their GP. Logged first. */
export async function GET(request: NextRequest) {
  const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!fromClinicHub(request)) return notFound();
  const report = request.nextUrl.searchParams.get("report");
  if (report !== null && !z.uuid().safeParse(report).success) return notFound();
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.hasPatientView) return notFound();
  const patient = await getPortalPatientId();
  if (!patient) return notFound();
  return resultsPdfResponse({ patientId: patient.id, reportId: report ?? undefined, audience: "patient", exportedBy: user.fullName });
}
