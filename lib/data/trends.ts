import "server-only";

import type { TrendPoint } from "@/lib/data/results";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { analyseTrend, type Direction, type DriftFlag } from "@/lib/trends/drift";

export type ClinicTrendPoint = TrendPoint & { reportId: string; released: boolean; labName: string | null; unit: string | null };

export type ClinicMarkerTrend = {
  markerId: string;
  name: string;
  category: string;
  unit: string | null;
  refLow: number | null;
  refHigh: number | null;
  points: ClinicTrendPoint[];
  direction: Direction;
  flags: DriftFlag[];
  /** Results written as text, such as "not detected", newest first. */
  textValues: { date: string; value: string }[];
  /** Results in another unit than the latest, which no conversion covered: listed, but left out of the line and the flags. */
  otherUnits: ClinicTrendPoint[];
};

type Row = {
  marker_id: string;
  lab_report_id: string;
  value_numeric: number | string | null;
  value_text: string | null;
  unit: string | null;
  ref_low: number | string | null;
  ref_high: number | string | null;
  flag: TrendPoint["flag"];
  marker: { name: string; category: string; unit: string | null } | null;
  report: { sample_date: string | null; received_at: string; released_at: string | null; external_lab_name: string | null; archived_at: string | null } | null;
};

const num = (v: number | string | null) => {
  if (v === null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Every result a patient has ever had, one line per marker, oldest to newest, with the drift rules
 * applied. Read through the person's own session: row-level security decides what they may see, so
 * staff see results before release too (each point says whether it was released).
 */
export async function getPatientTrends(patientId: string, client?: SupabaseClient<Database>): Promise<ClinicMarkerTrend[]> {
  const supabase = client ?? (await createClient());
  const { data, error } = await supabase
    .from("results")
    .select(
      "marker_id, lab_report_id, value_numeric, value_text, unit, ref_low, ref_high, flag, marker:markers(name, category, unit), report:lab_reports!inner(sample_date, received_at, released_at, external_lab_name, archived_at)",
    )
    .eq("patient_id", patientId)
    .is("report.archived_at", null)
    .limit(5000);
  if (error) throw new Error("Could not load this patient's results.");

  const rows = (data as unknown as Row[])
    .filter((r) => r.report)
    .map((r) => ({ ...r, day: r.report!.sample_date ?? r.report!.received_at.slice(0, 10) }))
    .sort((a, b) => a.day.localeCompare(b.day));

  const byMarker = new Map<string, ClinicMarkerTrend>();
  for (const r of rows) {
    let trend = byMarker.get(r.marker_id);
    if (!trend) {
      trend = {
        markerId: r.marker_id,
        name: r.marker?.name ?? "Marker",
        category: r.marker?.category ?? "",
        unit: r.unit ?? r.marker?.unit ?? null,
        refLow: null,
        refHigh: null,
        points: [],
        direction: null,
        flags: [],
        textValues: [],
        otherUnits: [],
      };
      byMarker.set(r.marker_id, trend);
    }
    const value = num(r.value_numeric);
    if (value === null) {
      if (r.value_text) trend.textValues.unshift({ date: r.day, value: r.value_text });
      continue;
    }
    trend.points.push({ date: r.day, value, flag: r.flag, reportId: r.lab_report_id, released: r.report!.released_at !== null, labName: r.report!.external_lab_name, unit: r.unit ?? r.marker?.unit ?? null });
    // The latest result's range is the one the flags use.
    trend.refLow = num(r.ref_low);
    trend.refHigh = num(r.ref_high);
  }

  for (const trend of byMarker.values()) {
    // Values are stored in the marker's own unit where the clinic has a conversion. Any left in
    // another unit (a lab the conversions do not cover) would fake or hide a change, so the line
    // and the flags use only results in the latest result's unit.
    const unit = trend.points[trend.points.length - 1]?.unit ?? null;
    const norm = (u: string | null) => (u ?? "").trim().toLowerCase().replace(/[µμ]/g, "u").replace(/\s+/g, "");
    const same = (u: string | null) => norm(u) === norm(unit);
    trend.otherUnits = trend.points.filter((p) => !same(p.unit));
    trend.points = trend.points.filter((p) => same(p.unit));
    trend.unit = unit;
    Object.assign(trend, analyseTrend(trend.points, trend.refLow, trend.refHigh));
  }

  return [...byMarker.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export const FLAG_ORDER: DriftFlag["kind"][] = ["out_now", "drifting", "repeated", "near_edge"];

/** The markers that need a look, most pressing first. */
export function flaggedTrends(trends: ClinicMarkerTrend[]): ClinicMarkerTrend[] {
  const rank = (t: ClinicMarkerTrend) => Math.min(...t.flags.map((f) => FLAG_ORDER.indexOf(f.kind)), FLAG_ORDER.length);
  return trends.filter((t) => t.flags.length > 0).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
