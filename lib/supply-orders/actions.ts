"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { SUPPLY_STATUSES } from "@/lib/supply-orders/constants";
import { isDay } from "@/lib/calendar/time";
import { pendingClient } from "@/lib/supabase/pending";

export type SupplyFormState = { error?: string; saved?: string; sentAt?: number };

const GENERIC = "That could not be saved. Please try again.";

async function requireTeam() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin")) return null;
  return user;
}

/** The team records an order sent to a pharmacy or supplier, so the patient can see where it went. */
export async function recordSupplyOrder(_state: SupplyFormState, formData: FormData): Promise<SupplyFormState> {
  const user = await requireTeam();
  if (!user) return { error: "Only doctors, PAs and admins record orders." };
  const parsed = z
    .object({
      patientId: z.uuid(),
      supplier: z.string().trim().min(1, "Choose where it was sent.").max(120),
      kind: z.enum(["prescription", "supplement"]),
      items: z.string().trim().min(1, "Say what was sent.").max(500, "Use 500 characters or fewer."),
      sentOn: z.string().refine(isDay, "Give the date it was sent."),
      tracking: z.string().trim().max(200).optional(),
      note: z.string().trim().max(300).optional(),
    })
    .safeParse({
      patientId: formData.get("patientId"),
      supplier: formData.get("supplier"),
      kind: formData.get("kind"),
      items: formData.get("items"),
      sentOn: formData.get("sentOn"),
      tracking: formData.get("tracking") || undefined,
      note: formData.get("note") || undefined,
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC };
  if (!(await allowAuthAttempt("repeat-request", user.email))) return { error: "Too many at once. Please wait a while and try again." };
  const d = parsed.data;
  const { error } = await (await pendingClient()).from("supply_orders").insert({
    patient_id: d.patientId,
    supplier: d.supplier,
    kind: d.kind,
    items: d.items,
    sent_on: d.sentOn,
    tracking: d.tracking ?? null,
    note: d.note ?? null,
  });
  if (error) return { error: GENERIC };
  revalidatePath(`/clinic/patients/${d.patientId}`);
  return { saved: "Order added. The patient can see it on their prescriptions page.", sentAt: Date.now() };
}

/** The team moves an order on (dispatched, delivered), adds tracking or a note, or archives one added by mistake. */
export async function updateSupplyOrder(_state: SupplyFormState, formData: FormData): Promise<SupplyFormState> {
  const user = await requireTeam();
  if (!user) return { error: "Only doctors, PAs and admins update orders." };
  const parsed = z
    .object({
      id: z.uuid(),
      patientId: z.uuid(),
      status: z.enum(SUPPLY_STATUSES),
      tracking: z.string().trim().max(200),
      note: z.string().trim().max(300),
      archive: z.boolean(),
    })
    .safeParse({
      id: formData.get("id"),
      patientId: formData.get("patientId"),
      status: formData.get("status"),
      tracking: formData.get("tracking") ?? "",
      note: formData.get("note") ?? "",
      archive: formData.get("archive") === "on",
    });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC };
  const d = parsed.data;
  const { data, error } = await (await pendingClient())
    .from("supply_orders")
    .update({ status: d.status, tracking: d.tracking || null, note: d.note || null, archived_at: d.archive ? new Date().toISOString() : null })
    .eq("id", d.id)
    .eq("patient_id", d.patientId)
    .select("id");
  if (error || !data?.length) return { error: GENERIC };
  revalidatePath(`/clinic/patients/${d.patientId}`);
  return { saved: d.archive ? "Archived." : "Saved.", sentAt: Date.now() };
}

/** An admin adds a pharmacy or supplier to the list orders can go to. */
export async function addSupplier(_state: SupplyFormState, formData: FormData): Promise<SupplyFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isAdmin) return { error: "Only admins keep the supplier list." };
  const parsed = z
    .object({ name: z.string().trim().min(1, "Give the name.").max(120, "Use 120 characters or fewer."), kind: z.enum(["pharmacy", "supplements"]) })
    .safeParse({ name: formData.get("name"), kind: formData.get("kind") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC };
  const { error } = await (await pendingClient()).from("suppliers").insert({ name: parsed.data.name, kind: parsed.data.kind });
  if (error) return { error: error.code === "23505" ? "That name is already on the list." : GENERIC };
  revalidatePath("/clinic/prescriptions");
  return { saved: `${parsed.data.name} added.`, sentAt: Date.now() };
}

/** An admin takes a supplier off the list, or puts it back. Orders already sent keep its name. */
export async function setSupplierActive(_state: SupplyFormState, formData: FormData): Promise<SupplyFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isAdmin) return { error: "Only admins keep the supplier list." };
  const parsed = z.object({ id: z.uuid(), active: z.enum(["yes", "no"]) }).safeParse({ id: formData.get("id"), active: formData.get("active") });
  if (!parsed.success) return { error: GENERIC };
  const { data, error } = await (await pendingClient()).from("suppliers").update({ active: parsed.data.active === "yes" }).eq("id", parsed.data.id).select("id");
  if (error || !data?.length) return { error: GENERIC };
  revalidatePath("/clinic/prescriptions");
  return { saved: "Saved.", sentAt: Date.now() };
}
