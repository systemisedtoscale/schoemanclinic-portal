"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { refreshAdminNote } from "@/lib/ghl/admin-note";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { SUPPLY_STATUSES } from "@/lib/supply-orders/constants";
import { isDay } from "@/lib/calendar/time";
import { orderUpdateEmail } from "@/lib/email/templates/app";
import { getSiteUrl } from "@/lib/env";
import { notifyPatient } from "@/lib/notify/patient";
import { pendingClient } from "@/lib/supabase/pending";

export type SupplyFormState = { error?: string; saved?: string; sentAt?: number };

const GENERIC = "That could not be saved. Please try again.";

/** A content-free update: the order moved on. Returns whether any message reached them. */
async function tellPatient(patientId: string, delivered: boolean): Promise<boolean> {
  try {
    const siteUrl = getSiteUrl();
    const link = "/portal/prescriptions#orders";
    const first = (await (await pendingClient()).from("patient_profiles").select("first_name").eq("id", patientId).maybeSingle()).data?.first_name;
    const delivery = await notifyPatient(patientId, {
      topic: "messages",
      notice: { title: delivered ? "Order delivered" : "Order on its way", body: "See where it is on your prescriptions page.", link },
      email: orderUpdateEmail({ siteUrl, firstName: first, portalUrl: `${siteUrl}${link}`, delivered }),
      whatsapp: `${first ? `Hello ${first}` : "Hello"}, there is an update on an order the clinic sent for you. Please sign in to your portal to see it.`,
    });
    return delivery.email === "sent" || delivery.whatsapp === "sent";
  } catch {
    return false;
  }
}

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
  after(() => refreshAdminNote(d.patientId));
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
  if (!(await allowAuthAttempt("repeat-request", user.email))) return { error: "Too many at once. Please wait a while and try again." };
  const d = parsed.data;
  const client = await pendingClient();
  const before = await client.from("supply_orders").select("status").eq("id", d.id).eq("patient_id", d.patientId).maybeSingle();
  const { data, error } = await client
    .from("supply_orders")
    .update({ status: d.status, tracking: d.tracking || null, note: d.note || null, archived_at: d.archive ? new Date().toISOString() : null })
    .eq("id", d.id)
    .eq("patient_id", d.patientId)
    .select("id");
  if (error || !data?.length) return { error: GENERIC };
  revalidatePath(`/clinic/patients/${d.patientId}`);
  after(() => refreshAdminNote(d.patientId));
  // The patient hears when an order is dispatched or delivered: never what it is or where from.
  // Only moving forward tells them, once: an order set back and forth does not message them each time.
  const rank = { sent: 0, preparing: 1, dispatched: 2, delivered: 3, cancelled: -1 } as const;
  const was = (before.data?.status ?? "sent") as keyof typeof rank;
  const movedOn = !d.archive && (d.status === "dispatched" || d.status === "delivered") && rank[d.status] > rank[was];
  if (!movedOn) return { saved: d.archive ? "Archived." : "Saved.", sentAt: Date.now() };
  const told = await tellPatient(d.patientId, d.status === "delivered");
  return { saved: told ? "Saved. The patient has been told." : "Saved. The patient could not be told, so please let them know.", sentAt: Date.now() };
}

/** An admin adds a pharmacy or supplier to the list orders can go to. */
export async function addSupplier(_state: SupplyFormState, formData: FormData): Promise<SupplyFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isAdmin) return { error: "Only admins keep the supplier list." };
  if (!(await allowAuthAttempt("repeat-request", user.email))) return { error: "Too many at once. Please wait a while and try again." };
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
