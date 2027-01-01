import "server-only";

import { NextResponse } from "next/server";

import { OrderError } from "@/lib/labs/hl7-order";
import { requestFormPdf } from "@/lib/labs/request-form";
import { UnprintableCharacter } from "@/lib/pdf/writer";
import { pendingClient } from "@/lib/supabase/pending";

const headers = { "Cache-Control": "no-store" };

/** The request form as a PDF. The database decides who may have it, and only a paid TDL order has one. */
export async function requestFormResponse(orderId: string): Promise<NextResponse> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.rpc("tdl_request_form", { _order: orderId });
  const form = data?.[0];
  if (error || !form) return new NextResponse(null, { status: 404, headers });
  try {
    return new NextResponse(new Uint8Array(requestFormPdf(form)), {
      headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="blood-test-request-form.pdf"' },
    });
  } catch (e) {
    if (!(e instanceof OrderError) && !(e instanceof UnprintableCharacter)) console.error("A request form could not be made.");
    return new NextResponse("The form could not be made. Please call the clinic on +44 (0)20 3006 3224.", { status: 422, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
}
