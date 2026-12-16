"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { isStripeConfigured } from "@/lib/env";
import { archiveStripeProduct, createStripeProduct, getStripeProduct, repriceStripeProduct, StripeRefused, updateStripeProduct } from "@/lib/stripe/products";
import { pendingClient } from "@/lib/supabase/pending";

/** Writes the change to Clinic Hub's audit log, as the person (S-495). A failure is logged, never hidden. */
async function record(action: "created" | "updated" | "repriced" | "archived", productId: string, metadata: Record<string, string | number> = {}) {
  const supabase = await pendingClient();
  const { error } = await supabase.rpc("log_product_change", { _action: action, _product: productId, _metadata: metadata });
  if (error) console.error("A product change was not written to the audit log.");
}

export type ProductFormState = { error?: string; saved?: string };

const GENERIC_FAILURE = "We could not do that. Please try again.";

async function requireManager() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin")) return null;
  return user;
}

/** Stripe's answer, in words a person can act on. 401 and 403 mean the key lacks a permission. */
function stripeError(e: unknown): string {
  if (e instanceof StripeRefused && (e.status === 401 || e.status === 403)) {
    return "Stripe refused: the clinic's Stripe key needs write access to Products and Prices (Stripe, Developers, API keys).";
  }
  return "Stripe could not save that. Please try again.";
}

const pounds = z
  .string()
  .trim()
  .regex(/^\d{1,5}(\.\d{1,2})?$/, "Enter a price in pounds, such as 180 or 180.00.")
  .transform((v) => Math.round(Number(v) * 100))
  .refine((p) => p >= 50 && p <= 5_000_000, "Enter a price between £0.50 and £50,000.");

const productSchema = z.object({
  name: z.string().trim().min(1, "Give the product a name.").max(200, "Use 200 characters or fewer."),
  description: z
    .string()
    .trim()
    .max(500, "Use 500 characters or fewer.")
    .transform((v) => v || null),
  price: pounds,
});

function read(formData: FormData, k: string): string {
  const v = formData.get(k);
  return typeof v === "string" ? v : "";
}

/** Adds a product to the clinic's Stripe catalogue, with its one-off price in pounds. */
export async function addProduct(_state: ProductFormState, formData: FormData): Promise<ProductFormState> {
  const user = await requireManager();
  if (!user) return { error: "Only doctors, PAs and admins manage products." };
  if (!isStripeConfigured()) return { error: "Stripe is not connected." };
  const parsed = productSchema.safeParse({ name: read(formData, "name"), description: read(formData, "description"), price: read(formData, "price") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("bloods-order", user.email))) return { error: "Too many attempts at once. Please wait a while and try again." };
  // One key per form, so pressing twice or a retry never makes two products.
  const key = z.uuid().safeParse(read(formData, "key")).success ? read(formData, "key") : randomUUID();
  try {
    const made = await createStripeProduct({ name: parsed.data.name, description: parsed.data.description, amountPence: parsed.data.price, key });
    await record("created", made.productId, { pence: parsed.data.price });
  } catch (e) {
    return { error: stripeError(e) };
  }
  revalidatePath("/clinic/products");
  return { saved: `Added: ${parsed.data.name}. It is in the Billing tab now.` };
}

/** Changes a product's name, description or price. A new price replaces the old one; links already sent keep theirs. */
export async function updateProduct(_state: ProductFormState, formData: FormData): Promise<ProductFormState> {
  const user = await requireManager();
  if (!user) return { error: "Only doctors, PAs and admins manage products." };
  if (!isStripeConfigured()) return { error: "Stripe is not connected." };
  const ids = z
    .object({ productId: z.string().regex(/^prod_[A-Za-z0-9]{1,250}$/), priceId: z.string().regex(/^price_[A-Za-z0-9]{1,250}$/) })
    .safeParse({ productId: read(formData, "productId"), priceId: read(formData, "priceId") });
  const parsed = productSchema.safeParse({ name: read(formData, "name"), description: read(formData, "description"), price: read(formData, "price") });
  if (!ids.success) return { error: GENERIC_FAILURE };
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("bloods-order", user.email))) return { error: "Too many attempts at once. Please wait a while and try again." };
  // The current price, from Stripe itself and for this product, never from the form (S-497).
  const current = await getStripeProduct(ids.data.priceId);
  if (!current || current.productId !== ids.data.productId) return { error: "This product has changed in the meantime. Reload the page and try again." };
  try {
    await updateStripeProduct({ productId: ids.data.productId, name: parsed.data.name, description: parsed.data.description });
    await record("updated", ids.data.productId);
    if (parsed.data.price !== current.amountPence) {
      await repriceStripeProduct({ productId: ids.data.productId, oldPriceId: ids.data.priceId, amountPence: parsed.data.price, key: `${ids.data.priceId}-${parsed.data.price}` });
      await record("repriced", ids.data.productId, { from_pence: current.amountPence, to_pence: parsed.data.price });
    }
  } catch (e) {
    return { error: stripeError(e) };
  }
  revalidatePath("/clinic/products");
  return { saved: "Saved." };
}

/** Archives a product: it leaves the catalogue and the Billing tab; past payments stay in Stripe. */
export async function archiveProduct(_state: ProductFormState, formData: FormData): Promise<ProductFormState> {
  const user = await requireManager();
  if (!user) return { error: "Only doctors, PAs and admins manage products." };
  const id = z.string().regex(/^prod_[A-Za-z0-9]{1,250}$/).safeParse(read(formData, "productId"));
  if (!id.success) return { error: GENERIC_FAILURE };
  if (!isStripeConfigured()) return { error: "Stripe is not connected." };
  if (!(await allowAuthAttempt("bloods-order", user.email))) return { error: "Too many attempts at once. Please wait a while and try again." };
  try {
    await archiveStripeProduct(id.data);
    await record("archived", id.data);
  } catch (e) {
    return { error: stripeError(e) };
  }
  revalidatePath("/clinic/products");
  return { saved: "Archived." };
}
