import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { formatDate } from "@/lib/format";
import { buildPdf, readPicture, type Block } from "@/lib/pdf/writer";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

/**
 * Results as a branded PDF: for a doctor sending them to a colleague for a referral, or a patient
 * sending them to their GP (Dr Schoeman's review, 9 December 2026). Everything is read through the
 * signed-in person's session, so row-level security decides what they get: a patient only ever has
 * released results. The export is written to the activity log before the file is sent, and nothing
 * is sent if it cannot be.
 */

export class NothingToExport extends Error {}

type Audience = "clinic" | "patient";

const FLAG_WORDS: Record<string, string> = {
  normal: "In range",
  low: "Low",
  high: "High",
  borderline: "Borderline",
  critical: "Critical",
};

/** Superscript digits in a unit (10⁹/L) written with a caret, which the PDF's font can print. */
function printable(text: string): string {
  const sup: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };
  return text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (run) => `^${[...run].map((c) => sup[c]).join("")}`);
}

function range(low: number | null, high: number | null): string {
  if (low !== null && high !== null) return `range ${low} to ${high}`;
  if (high !== null) return `range below ${high}`;
  if (low !== null) return `range above ${low}`;
  return "no fixed range";
}

let logo: ReturnType<typeof readPicture> | undefined;
async function clinicLogo() {
  if (logo === undefined) {
    try {
      logo = readPicture(await readFile(path.join(process.cwd(), "public/brand/schoemanClinic-logo.png")));
    } catch {
      logo = null;
    }
  }
  return logo;
}

type ReportRow = {
  id: string;
  sample_date: string | null;
  status: string;
  released_at: string | null;
  external_lab_name: string | null;
  results: {
    value_numeric: number | string | null;
    value_text: string | null;
    unit: string | null;
    ref_low: number | string | null;
    ref_high: number | string | null;
    flag: string | null;
    doctor_comment: string | null;
    marker: { name: string; category: string | null } | null;
  }[];
};

const num = (v: number | string | null) => (v === null || v === "" ? null : Number(v));

export async function resultsPdf({
  patientId,
  reportId,
  audience,
  exportedBy,
}: {
  patientId: string;
  reportId?: string;
  audience: Audience;
  exportedBy: string;
}): Promise<{ pdf: Buffer; filename: string }> {
  const supabase = await createClient();
  const patient = await supabase.from("patient_profiles").select("first_name, last_name, date_of_birth, clinic_ref").eq("id", patientId).maybeSingle();
  if (patient.error || !patient.data) throw new NothingToExport();

  let query = supabase
    .from("lab_reports")
    .select(
      "id, sample_date, status, released_at, external_lab_name, results(value_numeric, value_text, unit, ref_low, ref_high, flag, doctor_comment, marker:markers(name, category))",
    )
    .eq("patient_id", patientId)
    .order("sample_date", { ascending: false, nullsFirst: false })
    .limit(200);
  // Patients only ever have released results; the clinic exports what a doctor has reviewed.
  query = audience === "patient" ? query.not("released_at", "is", null) : query.in("status", ["reviewed", "released"]);
  if (reportId) query = query.eq("id", reportId);
  const { data, error } = await query;
  if (error) throw new Error("Could not load the results.");
  const reports = (data as unknown as ReportRow[]).filter((r) => r.results.length > 0);
  if (reports.length === 0) throw new NothingToExport();

  const p = patient.data;
  const name = `${p.first_name} ${p.last_name}`;
  const picture = await clinicLogo();
  const blocks: Block[] = [];
  if (picture) blocks.push({ picture, maxWidth: 130, maxHeight: 56 });
  else blocks.push({ text: "The Schoeman Clinic", bold: true, size: 16 });
  blocks.push({ text: reports.length === 1 ? "Blood test results" : "Blood test results, all reports", bold: true, size: 15, gap: 18 });
  blocks.push({ text: `${printable(name)}\nBorn ${formatDate(p.date_of_birth)} · Clinic reference ${p.clinic_ref}`, gap: 6 });

  for (const report of reports) {
    const when = report.sample_date ? `Sample taken ${formatDate(report.sample_date)}` : "Sample date not recorded";
    const lab = report.external_lab_name ? ` · ${printable(report.external_lab_name)}` : "";
    const state = report.released_at ? ` · Reviewed and released ${formatDate(report.released_at)}` : " · Reviewed by a doctor";
    blocks.push({ text: `${when}${lab}${state}`, bold: true, size: 12, gap: 18, keepWithNext: true });
    const byCategory = new Map<string, ReportRow["results"]>();
    for (const r of report.results) {
      const key = r.marker?.category || "Other";
      byCategory.set(key, [...(byCategory.get(key) ?? []), r]);
    }
    for (const [category, rows] of [...byCategory.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      blocks.push({ text: printable(category), bold: true, size: 10.5, gap: 8, keepWithNext: true });
      for (const r of rows.sort((a, b) => (a.marker?.name ?? "").localeCompare(b.marker?.name ?? ""))) {
        const value = r.value_numeric !== null && r.value_numeric !== "" ? String(r.value_numeric) : (r.value_text ?? "");
        const unit = r.unit ? ` ${r.unit}` : "";
        const flag = r.flag ? FLAG_WORDS[r.flag] ?? r.flag : "";
        let line = `${r.marker?.name ?? "Marker"}: ${value}${unit} (${range(num(r.ref_low), num(r.ref_high))})${flag ? `. ${flag}` : ""}`;
        if (r.doctor_comment) line += `\nDoctor's comment: ${r.doctor_comment}`;
        blocks.push({ text: printable(line), size: 9.5, gap: 2 });
      }
    }
  }

  blocks.push({
    text:
      audience === "patient"
        ? "These results were reviewed by a doctor at The Schoeman Clinic. Ranges are the laboratory's. If you are sharing them with another doctor, they can contact the clinic for more detail."
        : "Ranges are the laboratory's. Please contact the clinic for the original laboratory report or any further detail.",
    size: 9,
    gap: 20,
  });

  const today = new Date().toISOString();
  const pdf = buildPdf(blocks, {
    title: `Blood test results, ${printable(name)}`,
    footer: [
      "The Schoeman Clinic · info@theschoemanclinic.com · +44 (0)20 3006 3224",
      `Confidential medical information. Exported ${formatDate(today)} by ${printable(exportedBy)}.`,
    ],
  });
  // Logged once the file is made, so a file that cannot be made leaves no export in the log; and it
  // is only sent if the log was written.
  const logged = await (await pendingClient()).rpc("log_results_export", { _patient: patientId, _reports: reports.map((r) => r.id) });
  if (logged.error) throw new Error("The export could not be logged, so it was not made.");
  const slug = `${p.first_name}-${p.last_name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { pdf, filename: `results-${slug || "patient"}-${today.slice(0, 10)}.pdf` };
}
