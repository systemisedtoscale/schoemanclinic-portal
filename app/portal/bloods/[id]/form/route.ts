import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { getPortalPatientId } from "@/lib/data/education";
import { getOrder } from "@/lib/data/orders";
import { requestFormResponse } from "@/lib/labs/request-form-response";
import { areTdlOrdersLive } from "@/lib/labs/tdl-orders";

/** The patient's own request form, to print and take to TDL. Off until TDL has approved the form. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !z.uuid().safeParse(id).success || !areTdlOrdersLive()) return notFound();
  // The portal shows the patient currently chosen in it, never another record the person can read.
  const [patient, order] = await Promise.all([getPortalPatientId(), getOrder(id)]);
  if (!patient || !order || order.patientId !== patient.id) return notFound();
  return requestFormResponse(id);
}
