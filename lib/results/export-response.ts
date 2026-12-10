import "server-only";

import { NextResponse } from "next/server";

import { UnprintableCharacter } from "@/lib/pdf/writer";
import { NothingToExport, resultsPdf } from "@/lib/results/export";

type Args = Parameters<typeof resultsPdf>[0];

const plain = (message: string, status: number) =>
  new NextResponse(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * Only a link followed from Clinic Hub itself (or typed in), never one on another site: an export
 * writes a permanent row to the activity log, so a stray link must not make one.
 */
export function fromClinicHub(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

/** The PDF as a download, or a plain message saying why it could not be made. */
export async function resultsPdfResponse(args: Args): Promise<NextResponse> {
  try {
    const { pdf, filename } = await resultsPdf(args);
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof NothingToExport) return plain("There are no reviewed results to export.", 404);
    if (error instanceof UnprintableCharacter) return plain(error.message, 422);
    return plain("The PDF could not be made. Please try again.", 500);
  }
}
