"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { paymentRequestEmail } from "@/lib/email/templates/app";
import { getSiteUrl, isStripeConfigured } from "@/lib/env";
import { notifyPatient } from "@/lib/notify/patient";
import { createChargePaymentLink, deactivatePaymentLink, expireChargeCheckout, getStripeProduct } from "@/lib/stripe/products";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin, pendingClient } from "@/lib/supabase/pending";

export type BillingFormState = { error?: string; saved?: string };

const GENERIC_FAILURE = "We could not do that. Please try again.";
const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;

function friendly(error: { code?: string; message: string }): string {
  return ["42501", "22023", "23505"].includes(error.code ?? "") ? error.message : GENERIC_FAILURE;
}

async function requireBiller() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin")) return null;
  return user;
}

/**
 * Asks a patient to pay for one product from the clinic's Stripe catalogue. The price is read from
 * Stripe, never taken from the form; the request is kept, then a Stripe payment link is made (one
 * payment, open until it is paid or cancelled) and sent to the patient by email and WhatsApp with the
 * amount only, never what it is for.
 */
export async function requestPayment(_state: BillingFormState, formData: FormData): Promise<BillingFormState> {
  const user = await requireBiller();
  if (!user) return { error: "Only doctors, PAs and admins ask for payments." };
  if (!isStripeConfigured()) return { error: "Stripe is not connected." };
  const appointment = formData.get("appointmentId");
  const parsed = z
    .object({ patientId: z.uuid(), priceId: z.string().regex(/^price_[A-Za-z0-9]{1,200}$/, "Choose a product."), appointmentId: z.uuid().nullable() })
    .safeParse({ patientId: formData.get("patientId"), priceId: formData.get("priceId"), appointmentId: typeof appointment === "string" && appointment ? appointment : null });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("bloods-order", user.email))) return { error: "Too many attempts at once. Please wait a while and try again." };
  const product = await getStripeProduct(parsed.data.priceId);
  if (!product) return { error: "That product is not available in Stripe. Check it is active, in pounds and a one-off price." };

  const supabase = await pendingClient();
  const created = await supabase.rpc("create_patient_charge", {
    _patient: parsed.data.patientId,
    _appointment: parsed.data.appointmentId,
    _price: product.priceId,
    _description: product.name,
    _amount: product.amountPence,
  });
  if (created.error || !created.data) return { error: created.error ? friendly(created.error) : GENERIC_FAILURE };
  const chargeId = created.data;

  const siteUrl = getSiteUrl();
  let page: { id: string; url: string };
  try {
    page = await createChargePaymentLink({ chargeId, priceId: product.priceId, successUrl: `${siteUrl}/paid?done=1` });
  } catch {
    await supabase.rpc("cancel_patient_charge", { _charge: chargeId });
    return { error: "Stripe could not make the payment link. Check the key can write Payment Links, then try again." };
  }
  const attached = await pendingAdmin(createAdminClient()).rpc("attach_charge_link", { _charge: chargeId, _link: page.id, _url: page.url });
  if (attached.error) {
    await deactivatePaymentLink(page.id);
    await supabase.rpc("cancel_patient_charge", { _charge: chargeId });
    return { error: friendly(attached.error) };
  }

  let told = false;
  try {
    const patient = await createAdminClient().from("patient_profiles").select("first_name").eq("id", parsed.data.patientId).maybeSingle();
    const amount = pounds(product.amountPence);
    const delivery = await notifyPatient(parsed.data.patientId, {
      topic: "payments",
      email: paymentRequestEmail({ siteUrl, firstName: patient.data?.first_name, amount, payUrl: page.url }),
      whatsapp: `Hello ${patient.data?.first_name ?? ""}, The Schoeman Clinic has sent you a payment request for ${amount}. Pay securely here: ${page.url}`,
    });
    told = delivery.email === "sent" || delivery.whatsapp === "sent";
  } catch {
    console.error("A payment request was not delivered.");
  }
  revalidatePath(`/clinic/patients/${parsed.data.patientId}`);
  return {
    saved: told
      ? `Sent: ${product.name}, ${pounds(product.amountPence)}. The patient has the link by email or WhatsApp.`
      : `Made: ${product.name}, ${pounds(product.amountPence)}, but the patient could not be told. Copy the link from the list and send it.`,
  };
}

/** Cancels a request not yet paid, and closes its Stripe page so it cannot be paid. */
export async function cancelPayment(_state: BillingFormState, formData: FormData): Promise<BillingFormState> {
  const user = await requireBiller();
  if (!user) return { error: "Only doctors, PAs and admins cancel payment requests." };
  const parsed = z.object({ chargeId: z.uuid(), patientId: z.uuid() }).safeParse({ chargeId: formData.get("chargeId"), patientId: formData.get("patientId") });
  if (!parsed.success) return { error: GENERIC_FAILURE };
  const supabase = await pendingClient();
  const { data: charge } = await supabase.from("patient_charges").select("checkout_session_id, payment_link_id, status").eq("id", parsed.data.chargeId).maybeSingle();
  if (!charge || !["draft", "sent"].includes(charge.status)) return { error: "Only a payment request not yet paid can be cancelled." };
  if (charge.payment_link_id && !(await deactivatePaymentLink(charge.payment_link_id))) {
    return { error: "Stripe could not close the payment link. Please try again." };
  }
  if (charge.checkout_session_id && !(await expireChargeCheckout(charge.checkout_session_id))) {
    return { error: "Stripe could not close the payment page. Please try again." };
  }
  const { error } = await supabase.rpc("cancel_patient_charge", { _charge: parsed.data.chargeId });
  if (error) return { error: friendly(error) };
  revalidatePath(`/clinic/patients/${parsed.data.patientId}`);
  return { saved: "Cancelled. The payment link no longer works." };
}
