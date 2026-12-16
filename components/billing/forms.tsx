"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { cancelPayment, requestPayment, type BillingFormState } from "@/lib/billing/actions";
import { formatMoney } from "@/lib/format";

const initial: BillingFormState = {};

/** Asks the patient to pay for a product from the clinic's Stripe catalogue, by a payment link that stays open until paid or cancelled. */
export function RequestPaymentForm({
  patientId,
  products,
  appointments,
}: {
  patientId: string;
  products: { priceId: string; name: string; amountPence: number }[];
  appointments: { id: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(requestPayment, initial);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="patientId" value={patientId} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="charge-product">Product</Label>
          <Select id="charge-product" name="priceId" required defaultValue="">
            <option value="" disabled>
              Choose a product
            </option>
            {products.map((p) => (
              <option key={p.priceId} value={p.priceId}>
                {p.name}, {formatMoney(p.amountPence)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="charge-appointment">For an appointment (optional)</Label>
          <Select id="charge-appointment" name="appointmentId" defaultValue="">
            <option value="">None</option>
            {appointments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <FormMessage state={state} />
      <div>
        <ConfirmButton loading={pending} confirmTitle="Send this payment request?" confirmText="The patient is sent a Stripe payment link by email and WhatsApp, with the amount only. It stays open until it is paid or you cancel it." confirmLabel="Send">
          Send payment link
        </ConfirmButton>
      </div>
    </form>
  );
}

export function CancelPaymentButton({ chargeId, patientId, label }: { chargeId: string; patientId: string; label: string }) {
  const [state, action, pending] = useActionState(cancelPayment, initial);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="chargeId" value={chargeId} />
      <input type="hidden" name="patientId" value={patientId} />
      <ConfirmButton size="sm" variant="ghost" loading={pending} confirmTitle={`Cancel ${label}?`} confirmText="The payment link stops working. Nothing has been paid." confirmLabel="Cancel the request">
        Cancel request<span className="sr-only"> for {label}</span>
      </ConfirmButton>
      <FormMessage state={state} />
    </form>
  );
}
