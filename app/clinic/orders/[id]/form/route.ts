import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { getOrder } from "@/lib/data/orders";
import { requestFormResponse } from "@/lib/labs/request-form-response";
import { areTdlOrdersLive } from "@/lib/labs/tdl-orders";
import { createClient } from "@/lib/supabase/server";

/** The request form for the team to print, once TDL has approved it. Opening it is logged first, as it names the patient. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin") || !z.uuid().safeParse(id).success || !areTdlOrdersLive()) return notFound();
  const order = await getOrder(id);
  if (!order) return notFound();
  const supabase = await createClient();
  const logged = await supabase.rpc("log_record_view", { _patient: order.patientId, _entity: "patient_profiles" });
  if (logged.error) return notFound();
  return requestFormResponse(id);
}
