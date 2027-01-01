"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { unprintableCharacter } from "@/lib/pdf/writer";
import { pendingClient } from "@/lib/supabase/pending";
import { httpsLink } from "@/lib/supplements/links";

const FIELDS = ["name", "brand", "purpose", "supplier", "link", "discountCode", "staffNote"] as const;
export type SupplementFields = Record<(typeof FIELDS)[number], string>;
/** `values` carries what was typed back to the form after a refusal, so nothing is lost. */
export type SupplementFormState = { error?: string; saved?: string; values?: SupplementFields };

const GENERIC_FAILURE = "We could not save that. Please try again.";
const DUPLICATE = "That product is already on the list from that supplier.";

/** Doctors and admins keep the list. Row-level security applies the same rule. */
async function requireKeeper() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "admin")) redirect("/clinic");
}

// A letter prints these in its PDF, which refuses a character it cannot print: better found here than after signing.
const printed = (max: number, tooLong: string) =>
  z
    .string()
    .trim()
    .max(max, tooLong)
    .superRefine((text, context) => {
      const character = unprintableCharacter(text);
      if (character) context.addIssue({ code: "custom", message: `The character "${character}" cannot be printed in a letter. Please replace it.` });
    });
const orNull = (text: string) => text || null;

const schema = z.object({
  name: printed(200, "Use 200 characters or fewer for the name.").refine((v) => v !== "", "Add the supplement's name."),
  brand: printed(120, "Use 120 characters or fewer for the brand.").transform(orNull),
  purpose: z.string().trim().max(200, "Use 200 characters or fewer for what it is for.").transform(orNull),
  supplier: printed(120, "Use 120 characters or fewer for the supplier.").refine((v) => v !== "", "Add the supplier."),
  link: z
    .string()
    .trim()
    .refine((v) => httpsLink(v) !== null, "Add the product's full web address, starting with https://.")
    .transform((v) => httpsLink(v) ?? v),
  discountCode: printed(60, "Use 60 characters or fewer for the code.").transform(orNull),
  staffNote: z.string().trim().max(500, "Use 500 characters or fewer for the note.").transform(orNull),
});

function readForm(formData: FormData) {
  const values = Object.fromEntries(
    FIELDS.map((key) => {
      const value = formData.get(key);
      return [key, typeof value === "string" ? value : ""];
    }),
  ) as SupplementFields;
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { values, error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  const { discountCode, staffNote, ...rest } = parsed.data;
  return { values, row: { ...rest, discount_code: discountCode, staff_note: staffNote } };
}

export async function addSupplement(_state: SupplementFormState, formData: FormData): Promise<SupplementFormState> {
  await requireKeeper();
  const form = readForm(formData);
  if (!form.row) return { error: form.error, values: form.values };
  const supabase = await pendingClient();
  const { error } = await supabase.from("supplements").insert(form.row);
  if (error) return { error: error.code === "23505" ? DUPLICATE : GENERIC_FAILURE, values: form.values };
  revalidatePath("/clinic/supplements");
  return { saved: `${form.row.name} is on the list.` };
}

export async function updateSupplement(_state: SupplementFormState, formData: FormData): Promise<SupplementFormState> {
  await requireKeeper();
  const id = z.uuid().safeParse(formData.get("id"));
  const form = readForm(formData);
  if (!id.success) return { error: GENERIC_FAILURE, values: form.values };
  if (!form.row) return { error: form.error, values: form.values };
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("supplements").update(form.row).eq("id", id.data).select("id");
  if (error || !data.length) return { error: error?.code === "23505" ? DUPLICATE : GENERIC_FAILURE, values: form.values };
  revalidatePath("/clinic/supplements", "layout");
  return { saved: "Saved. Letters already signed keep the details they were signed with." };
}

/** Takes a supplement off the list, or puts it back. It is never deleted. */
export async function setSupplementArchived(_state: SupplementFormState, formData: FormData): Promise<SupplementFormState> {
  await requireKeeper();
  const parsed = z.object({ id: z.uuid(), archived: z.enum(["true", "false"]) }).safeParse({ id: formData.get("id"), archived: formData.get("archived") });
  if (!parsed.success) return { error: GENERIC_FAILURE };
  const archive = parsed.data.archived === "true";
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("supplements")
    .update({ archived_at: archive ? new Date().toISOString() : null })
    .eq("id", parsed.data.id)
    .select("id");
  if (error || !data.length) return { error: error?.code === "23505" ? DUPLICATE : GENERIC_FAILURE };
  revalidatePath("/clinic/supplements", "layout");
  return { saved: archive ? "Taken off the list." : "Back on the list." };
}
