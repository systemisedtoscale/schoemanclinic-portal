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
export type FeedReport = { tests: { name: string; comments: string[]; lines: FeedLine[] }[]; unmapped: { code: string; name: string }[] };

/** Everything the lab sent for a report that came by the feed, with which lines are mapped to markers. */
export async function getFeedReport(reportId: string): Promise<FeedReport | null> {
  const supabase = await pendingClient();
  const { data: message } = await supabase.from("lab_feed_messages").select("provider, tests").eq("lab_report_id", reportId).maybeSingle();
  if (!message) return null;
  const [{ data: codes }, { data: results }] = await Promise.all([
    supabase.from("marker_lab_codes").select("code, marker_id").eq("provider", message.provider),
    supabase.from("results").select("marker_id").eq("lab_report_id", reportId),
  ]);
  const markerOf = new Map((codes ?? []).map((c) => [c.code, c.marker_id]));
  const filed = new Set((results ?? []).map((r) => r.marker_id));
  // The first line for a marker is the one filed, as in import_lab_feed.
  const used = new Set<string>();
  const unmapped = new Map<string, string>();
  const tests = readTests(message.tests).map((t) => ({
    name: t.name,
    comments: t.comments ?? [],
    lines: (t.observations ?? []).map((o) => {
      const marker = markerOf.get(o.code);
      const isMapped = Boolean(marker && filed.has(marker) && !used.has(marker));
      if (marker && isMapped) used.add(marker);
      if (!marker && o.code) unmapped.set(o.code, o.name);
      return { code: o.code, name: o.name, value: o.value, unit: o.unit, range: o.range, abnormal: o.abnormal, comments: o.comments ?? [], mapped: isMapped };
    }),
  }));
  return { tests, unmapped: [...unmapped].map(([code, name]) => ({ code, name })) };
}
