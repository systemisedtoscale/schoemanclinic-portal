import "server-only";

import { todayInLondon } from "@/lib/calendar/time";
import { CHECK_IN_LATEST_DAYS } from "@/lib/check-ins/constants";
import { addDays } from "@/lib/format";
import { pendingClient } from "@/lib/supabase/pending";

export type CheckIn = { id: string; body: string; sendOn: string; author: string | null; status: "scheduled" | "sent" | "not_sent" | "unconfirmed" | "cancelled" };

/** A patient's check-ins, the next to send first. Row-level security decides who reads them. */
export async function listCheckIns(patientId: string): Promise<CheckIn[]> {
  const supabase = await pendingClient();
  const [rows, people] = await Promise.all([
    supabase.from("patient_check_ins").select("id, body, send_on, written_by, cancelled_at, claimed_at, sent").eq("patient_id", patientId).order("send_on", { ascending: false }).limit(50),
    supabase.rpc("get_staff_directory"),
  ]);
  if (rows.error) throw new Error("Could not load the check-ins.");
  const names = new Map((people.data ?? []).map((p) => [p.profile_id, p.full_name]));
  const tooLate = addDays(todayInLondon(), -CHECK_IN_LATEST_DAYS);
  const all = rows.data.map((r): CheckIn => ({
    id: r.id,
    body: r.body,
    sendOn: r.send_on,
    author: names.get(r.written_by) ?? null,
    status: r.cancelled_at ? "cancelled" : !r.claimed_at ? (r.send_on < tooLate ? "not_sent" : "scheduled") : r.sent === null ? "unconfirmed" : r.sent ? "sent" : "not_sent",
  }));
  return [...all.filter((c) => c.status === "scheduled").reverse(), ...all.filter((c) => c.status !== "scheduled")];
}
