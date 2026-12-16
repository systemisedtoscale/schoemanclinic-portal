import "server-only";

import type { Hl7Test } from "@/lib/labs/hl7";
import { pendingClient } from "@/lib/supabase/pending";

export type WaitingFeedMessage = {
  id: string;
  orderNumber: string;
  labName: string;
  labDateOfBirth: string | null;
  sampleDate: string | null;
  receivedAt: string;
  tests: string[];
  /** Why a message with a matching order still waits (a test message, results not final). */
  holdReason: string | null;
};

function readTests(value: unknown): Hl7Test[] {
  return Array.isArray(value) ? (value as Hl7Test[]) : [];
}

/** TDL messages waiting for a PA, through the person's session (RLS decides: PAs only). */
export async function getWaitingFeedMessages(): Promise<WaitingFeedMessage[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("lab_feed_messages")
    .select("id, order_number, lab_surname, lab_forename, lab_dob, sample_date, received_at, tests, hold_reason")
    .eq("status", "needs_match")
    .order("received_at", { ascending: true })
    .limit(100);
  if (error || !data) return [];
  return data.map((m) => ({
    id: m.id,
    orderNumber: m.order_number,
    labName: [m.lab_forename, m.lab_surname].filter(Boolean).join(" ") || "No name",
    labDateOfBirth: m.lab_dob,
    sampleDate: m.sample_date,
    receivedAt: m.received_at,
    tests: readTests(m.tests).map((t) => t.name),
    holdReason: m.hold_reason,
  }));
}

export type FeedLine = {
  code: string;
  name: string;
  value: string;
  unit: string | null;
  range: string | null;
  abnormal: string | null;
  comments: string[];
  /** In Clinic Hub's results for this report: mapped to a marker and filed (not skipped for its unit or as a repeat). */
  mapped: boolean;
};
export type FeedReport = {
  tests: { name: string; comments: string[]; lines: FeedLine[] }[];
  unmapped: { code: string; name: string }[];
  /** Why the report may not be final, and whether a doctor has confirmed since. */
  warnings: { warning: string; checked: boolean }[];
};

type FiledResult = {
  marker_id: string;
  value_numeric: number | null;
  value_text: string | null;
  unit: string | null;
  original_value: number | null;
  original_unit: string | null;
};

/** Whether this is the lab line the filed result was made from: same value, in the lab's unit. */
function isFiledLine(line: Hl7Test["observations"][number], result: FiledResult): boolean {
  if (line.numeric === null) return result.value_text === line.value.trim().slice(0, 200);
  const value = result.original_value ?? result.value_numeric;
  const unit = result.original_unit ?? result.unit;
  return value !== null && Number(value) === line.numeric && (line.unit ?? result.unit) === unit;
}

/** Everything the lab sent for a report that came by the feed, with which lines are mapped to markers. */
export async function getFeedReport(reportId: string): Promise<FeedReport | null> {
  const supabase = await pendingClient();
  const { data: message, error: messageError } = await supabase.from("lab_feed_messages").select("provider, tests").eq("lab_report_id", reportId).maybeSingle();
  if (messageError) throw new Error("Could not read what the lab sent for this report.");
  if (!message) return null;
  const [{ data: codes }, { data: results }, warnings] = await Promise.all([
    supabase.from("marker_lab_codes").select("code, marker_id").eq("provider", message.provider),
    supabase.from("results").select("marker_id, value_numeric, value_text, unit, original_value, original_unit").eq("lab_report_id", reportId),
    supabase.rpc("report_feed_warnings", { _report: reportId }),
  ]);
  // A report must not look final because the warnings could not be read.
  if (warnings.error) throw new Error("Could not check whether these results are final.");
  const markerOf = new Map((codes ?? []).map((c) => [c.code, c.marker_id]));
  const filed = new Map((results ?? []).map((r) => [r.marker_id, r]));
  // One line per marker is filed; a line skipped for its unit is not the one, even if it came first.
  const used = new Set<string>();
  const unmapped = new Map<string, string>();
  const tests = readTests(message.tests).map((t) => ({
    name: t.name,
    comments: t.comments ?? [],
    lines: (t.observations ?? []).map((o) => {
      const marker = markerOf.get(o.code);
      const result = marker ? filed.get(marker) : undefined;
      const isMapped = Boolean(marker && result && !used.has(marker) && isFiledLine(o, result));
      if (marker && isMapped) used.add(marker);
      if (!marker && o.code) unmapped.set(o.code, o.name);
      return { code: o.code, name: o.name, value: o.value, unit: o.unit, range: o.range, abnormal: o.abnormal, comments: o.comments ?? [], mapped: isMapped };
    }),
  }));
  return { tests, unmapped: [...unmapped].map(([code, name]) => ({ code, name })), warnings: warnings.data ?? [] };
}
