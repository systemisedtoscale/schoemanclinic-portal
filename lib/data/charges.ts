import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

export type ChargeRow = {
  id: string;
  description: string;
  amountPence: number;
  status: "draft" | "sent" | "paid" | "cancelled" | "expired";
  url: string | null;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string | null;
};

/** A patient's payment requests, newest first, through the person's session. A request sent as an older 24-hour checkout page shows as expired once past it; a payment link never expires. */
export async function listCharges(patientId: string): Promise<ChargeRow[]> {
  const supabase = await pendingClient();
  const { data } = await supabase
    .from("patient_charges")
    .select("id, description, amount_pence, status, checkout_url, created_at, paid_at, expires_at")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false })
    .limit(100);
  const now = new Date().toISOString();
  return (data ?? []).map((c) => ({
    id: c.id,
    description: c.description,
    amountPence: c.amount_pence,
    status: c.status === "sent" && c.expires_at && c.expires_at < now ? "expired" : (c.status as ChargeRow["status"]),
    url: c.status === "sent" ? c.checkout_url : null,
    createdAt: c.created_at,
    paidAt: c.paid_at,
    expiresAt: c.expires_at,
  }));
}

export type UnpaidCharge = { id: string; patientId: string; patientName: string; description: string; amountPence: number; askedAt: string; /** An older 24-hour checkout page that has closed, so a new request is needed. */ expired: boolean };

/** Payment requests sent from Clinic Hub and not paid yet, across every patient this person can open, oldest first. */
export async function listUnpaidCharges(): Promise<UnpaidCharge[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("patient_charges").select("id, patient_id, description, amount_pence, created_at, sent_at, expires_at").eq("status", "sent").order("created_at").limit(500);
  if (error) throw new Error("Could not load the payment requests.");
  if (data.length === 0) return [];
  const patients = await supabase
    .from("patient_profiles")
    .select("id, first_name, last_name")
    .in("id", [...new Set(data.map((c) => c.patient_id))]);
  if (patients.error) throw new Error("Could not load the payment requests.");
  const now = new Date().toISOString();
  const names = new Map(patients.data.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  return data.map((c) => ({
    id: c.id,
    patientId: c.patient_id,
    patientName: names.get(c.patient_id) ?? "Patient",
    description: c.description,
    amountPence: c.amount_pence,
    askedAt: c.sent_at ?? c.created_at,
    expired: c.expires_at !== null && c.expires_at < now,
  }));
}
