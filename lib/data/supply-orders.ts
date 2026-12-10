import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

import type { SupplyStatus } from "@/lib/supply-orders/constants";

export type SupplyOrder = {
  id: string;
  supplier: string;
  kind: "prescription" | "supplement";
  items: string;
  sentOn: string;
  status: SupplyStatus;
  tracking: string | null;
  note: string | null;
};
export type Supplier = { id: string; name: string; kind: "pharmacy" | "supplements" };

/** Orders sent for a patient, newest first. Row-level security decides who reads them; archived ones are left out. */
export async function listSupplyOrders(patientId: string): Promise<SupplyOrder[]> {
  const { data, error } = await (await pendingClient())
    .from("supply_orders")
    .select("id, supplier, kind, items, sent_on, status, tracking, note")
    .eq("patient_id", patientId)
    .is("archived_at", null)
    .order("sent_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Could not load the orders.");
  return data.map((o) => ({
    id: o.id,
    supplier: o.supplier,
    kind: o.kind as SupplyOrder["kind"],
    items: o.items,
    sentOn: o.sent_on,
    status: o.status as SupplyStatus,
    tracking: o.tracking,
    note: o.note,
  }));
}

/** The pharmacies and suppliers the team can choose from. */
export async function listSuppliers(): Promise<Supplier[]> {
  return (await listAllSuppliers()).filter((s) => s.active);
}

/** Every supplier, in use or not, for the admin who keeps the list. */
export async function listAllSuppliers(): Promise<(Supplier & { active: boolean })[]> {
  const { data, error } = await (await pendingClient()).from("suppliers").select("id, name, kind, active").order("name");
  if (error) return [];
  return data.map((s) => ({ id: s.id, name: s.name, kind: s.kind as Supplier["kind"], active: s.active }));
}

export type OpenSupplyOrder = SupplyOrder & { patientId: string; patientName: string };

/** Orders not yet delivered or cancelled, across every patient the person can see, for the admin overview. */
export async function listOpenSupplyOrders(): Promise<OpenSupplyOrder[]> {
  const client = await pendingClient();
  const { data, error } = await client
    .from("supply_orders")
    .select("id, patient_id, supplier, kind, items, sent_on, status, tracking, note")
    .is("archived_at", null)
    .in("status", ["sent", "preparing", "dispatched"])
    .order("sent_on", { ascending: true })
    .limit(300);
  if (error) throw new Error("Could not load the orders.");
  const ids = [...new Set(data.map((o) => o.patient_id))];
  const names = new Map<string, string>();
  if (ids.length) {
    const people = await client.from("patient_profiles").select("id, first_name, last_name").in("id", ids);
    for (const p of people.data ?? []) names.set(p.id, `${p.first_name} ${p.last_name}`);
  }
  return data.map((o) => ({
    id: o.id,
    patientId: o.patient_id,
    patientName: names.get(o.patient_id) ?? "Patient",
    supplier: o.supplier,
    kind: o.kind as SupplyOrder["kind"],
    items: o.items,
    sentOn: o.sent_on,
    status: o.status as SupplyStatus,
    tracking: o.tracking,
    note: o.note,
  }));
}
