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
