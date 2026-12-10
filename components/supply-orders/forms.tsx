"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { recordSupplyOrder, updateSupplyOrder, type SupplyFormState } from "@/lib/supply-orders/actions";
import { SUPPLY_STATUSES, SUPPLY_STATUS_LABELS, type SupplyStatus } from "@/lib/supply-orders/constants";

const initial: SupplyFormState = {};

/** Records an order sent to a pharmacy or supplier, so the patient can see where it went. */
export function RecordOrderForm({ patientId, suppliers, today }: { patientId: string; suppliers: { name: string; kind: "pharmacy" | "supplements" }[]; today: string }) {
  const [state, action, pending] = useActionState(recordSupplyOrder, initial);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" key={state.sentAt ?? "order"}>
      <input type="hidden" name="patientId" value={patientId} />
      <Field id="order-supplier" label="Sent to">
        <Select id="order-supplier" name="supplier" defaultValue="" required>
          <option value="" disabled>
            Choose where it went
          </option>
          <optgroup label="Pharmacies">
            {suppliers
              .filter((s) => s.kind === "pharmacy")
              .map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
          </optgroup>
          <optgroup label="Supplements">
            {suppliers
              .filter((s) => s.kind === "supplements")
              .map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
          </optgroup>
        </Select>
      </Field>
      <Field id="order-kind" label="What kind">
        <Select id="order-kind" name="kind" defaultValue="prescription">
          <option value="prescription">Prescription</option>
          <option value="supplement">Supplements</option>
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <Field id="order-items" label="What was sent (the patient sees this)">
          <Input id="order-items" name="items" maxLength={500} required placeholder="Vitamin D3 and K2, magnesium glycinate" />
        </Field>
      </div>
      <Field id="order-sent" label="Date sent">
        <Input id="order-sent" name="sentOn" type="date" defaultValue={today} max={today} required />
      </Field>
      <Field id="order-tracking" label="Tracking (optional)">
        <Input id="order-tracking" name="tracking" maxLength={200} />
      </Field>
      <div className="sm:col-span-2">
        <Field id="order-note" label="Note for the patient (optional)">
          <Input id="order-note" name="note" maxLength={300} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <div>
        <Button type="submit" size="sm" loading={pending}>
          Add order
        </Button>
      </div>
    </form>
  );
}

/** Moves an order on, adds tracking or a note, or archives one added by mistake. */
export function UpdateOrderForm({ patientId, order }: { patientId: string; order: { id: string; status: SupplyStatus; tracking: string | null; note: string | null } }) {
  const [state, action, pending] = useActionState(updateSupplyOrder, initial);
  const id = (name: string) => `order-${order.id}-${name}`;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="id" value={order.id} />
      <input type="hidden" name="patientId" value={patientId} />
      <Field id={id("status")} label="Status">
        <Select id={id("status")} name="status" defaultValue={order.status}>
          {SUPPLY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {SUPPLY_STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={id("tracking")} label="Tracking">
        <Input id={id("tracking")} name="tracking" defaultValue={order.tracking ?? ""} maxLength={200} />
      </Field>
      <Field id={id("note")} label="Note for the patient">
        <Input id={id("note")} name="note" defaultValue={order.note ?? ""} maxLength={300} />
      </Field>
      <label className="type-small flex items-center gap-2 sm:col-span-3">
        <input type="checkbox" name="archive" className="size-4 accent-secondary" />
        Added by mistake: archive it
      </label>
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
      <div>
        <Button type="submit" size="sm" variant="outline" loading={pending}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
