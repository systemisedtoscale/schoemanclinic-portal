"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { Supplement } from "@/lib/data/supplements";
import { addSupplement, setSupplementArchived, updateSupplement, type SupplementFields, type SupplementFormState } from "@/lib/supplements/actions";

const initial: SupplementFormState = {};
const EMPTY: SupplementFields = { name: "", brand: "", purpose: "", supplier: "", link: "", discountCode: "", staffNote: "" };

/** Add a supplement to the list, or change one. Doctors and admins. */
export function SupplementForm({ item, purposes, suppliers }: { item?: Supplement; purposes: string[]; suppliers: string[] }) {
  const [state, action, pending] = useActionState(item ? updateSupplement : addSupplement, initial);
  const values =
    state.values ??
    (item
      ? { name: item.name, brand: item.brand ?? "", purpose: item.purpose ?? "", supplier: item.supplier, link: item.link, discountCode: item.discountCode ?? "", staffNote: item.staffNote ?? "" }
      : EMPTY);
  return (
    <form action={action} className="flex flex-col gap-4">
      {item ? <input type="hidden" name="id" value={item.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="supplement-name" label="Name" required>
          <Input id="supplement-name" name="name" defaultValue={values.name} maxLength={200} required />
        </Field>
        <Field id="supplement-brand" label="Brand">
          <Input id="supplement-brand" name="brand" defaultValue={values.brand} maxLength={120} />
        </Field>
        <Field id="supplement-purpose" label="What it is for">
          <Input id="supplement-purpose" name="purpose" defaultValue={values.purpose} maxLength={200} list="supplement-purposes" />
        </Field>
        <Field id="supplement-supplier" label="Supplier" required>
          <Input id="supplement-supplier" name="supplier" defaultValue={values.supplier} maxLength={120} list="supplement-suppliers" required />
        </Field>
        <Field id="supplement-link" label="Link to the product (https)" required>
          <Input id="supplement-link" name="link" type="url" defaultValue={values.link} maxLength={500} placeholder="https://" required />
        </Field>
        <Field id="supplement-code" label="Discount code">
          <Input id="supplement-code" name="discountCode" defaultValue={values.discountCode} maxLength={60} autoComplete="off" />
        </Field>
      </div>
      <Field id="supplement-note" label="Note for the team (not printed in letters)">
        <Input id="supplement-note" name="staffNote" defaultValue={values.staffNote} maxLength={500} />
      </Field>
      <datalist id="supplement-purposes">
        {purposes.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="supplement-suppliers">
        {suppliers.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <FormMessage state={state} />
      <div>
        <Button type="submit" loading={pending}>
          {item ? "Save" : "Add to the list"}
        </Button>
      </div>
    </form>
  );
}

export function SupplementArchiveButton({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const [state, action, pending] = useActionState(setSupplementArchived, initial);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="archived" value={archived ? "false" : "true"} />
      <Button type="submit" size="sm" variant="ghost" loading={pending} aria-label={archived ? `Put ${name} back on the list` : `Take ${name} off the list`}>
        {archived ? "Put back" : "Take off the list"}
      </Button>
      {state.error ? (
        <span role="alert" className="type-small text-status-danger">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
