"use client";

import { useActionState, useState } from "react";
import { TriangleAlert } from "lucide-react";

import { MedicineInfoBox } from "@/components/prescriptions/medicine-info-box";
import { FormMessage } from "@/components/profile/form-message";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  addListMedicine,
  addMedication,
  cancelRepeat,
  changeMedication,
  decideRepeat,
  refundRepeat,
  setListMedicineArchived,
  type PrescriptionFormState,
} from "@/lib/prescriptions/actions";
import type { RequestStatus } from "@/lib/prescriptions/constants";

const initial: PrescriptionFormState = {};

export function WithdrawRequestButton({ requestId, byClinic = false }: { requestId: string; byClinic?: boolean }) {
  const [state, action, pending] = useActionState(cancelRepeat, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="requestId" value={requestId} />
      <div>
        <ConfirmButton
          variant="outline"
          loading={pending}
          confirmTitle="Withdraw this request?"
          confirmText={
            byClinic
              ? "It leaves the to-do list and the patient sees it as withdrawn. They can make a new request at any time."
              : "The clinic will not see it. You can make a new request at any time."
          }
        >
          Withdraw request
        </ConfirmButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** An admin refunds the whole fee of a declined request. It asks first: the money goes back and this cannot be undone. */
export function RefundRepeatButton({ requestId, amount }: { requestId: string; amount: string }) {
  const [state, action, pending] = useActionState(refundRepeat, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="requestId" value={requestId} />
      <div>
        <ConfirmButton
          variant="outline"
          loading={pending}
          confirmVariant="destructive"
          confirmTitle={`Refund ${amount}?`}
          confirmText={`${amount}, what is still paid, goes back to the patient's card. This cannot be undone. The patient is told.`}
        >
          Refund the fee
        </ConfirmButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** The team's next step on a request. Only the moves the database allows from here are offered. */
export function DecisionForm({ requestId, status, paid, pharmacies = [] }: { requestId: string; status: RequestStatus; paid: boolean; pharmacies?: string[] }) {
  const [state, action, pending] = useActionState(decideRepeat, initial);
  const options: { value: RequestStatus; label: string }[] =
    status === "requested"
      ? [
          { value: "approved", label: "Approve" },
          { value: "sent_to_pharmacy", label: "Mark as sent to the pharmacy" },
          { value: "declined", label: "Decline" },
        ]
      : [
          { value: "sent_to_pharmacy", label: "Mark as sent to the pharmacy" },
          { value: "declined", label: "Decline" },
        ];
  return (
    <form action={action} className="flex flex-col gap-4" key={state.sentAt ?? "decision"}>
      <input type="hidden" name="requestId" value={requestId} />
      {!paid ? (
        <Alert variant="warning">
          <TriangleAlert aria-hidden />
          <AlertDescription>This request has not been paid for online. Check payment before you go ahead.</AlertDescription>
        </Alert>
      ) : null}
      <Field id="decision-status" label="Next step">
        <Select id="decision-status" name="status" defaultValue={options[0]?.value}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>
      {pharmacies.length > 0 ? (
        <Field id="decision-pharmacy" label="Pharmacy (only when marking it sent to the pharmacy)">
          <Select id="decision-pharmacy" name="pharmacy" defaultValue="">
            <option value="">Not recorded</option>
            {pharmacies.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field id="decision-note" label="Note to the patient (needed when declining)">
        <Textarea id="decision-note" name="note" maxLength={2000} />
      </Field>
      <p className="type-small text-content-muted">The patient is told the request has moved on. They read your note in the portal, not in the email.</p>
      <FormMessage state={state} />
      <div>
        <Button type="submit" loading={pending}>
          Save next step
        </Button>
      </div>
    </form>
  );
}

export function AddMedicationForm({
  patientId,
  today,
  listNames,
  idPrefix = "",
  defaultKind = "prescription",
  current = [],
  allergies = [],
}: {
  patientId: string;
  today: string;
  listNames: string[];
  idPrefix?: string;
  defaultKind?: "prescription" | "supplement";
  /** The patient's current medicines and supplements, and allergies, shown in the information box. */
  current?: string[];
  allergies?: string[];
}) {
  const [state, action, pending] = useActionState(addMedication, initial);
  const [name, setName] = useState("");
  // A saved medicine clears the form, and the name with it.
  const [savedAt, setSavedAt] = useState(state.sentAt);
  if (state.sentAt !== savedAt) {
    setSavedAt(state.sentAt);
    setName("");
  }
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" key={state.sentAt ?? "medication"}>
      <input type="hidden" name="patientId" value={patientId} />
      <Field id={`${idPrefix}med-name`} label="Medicine">
        <Input id={`${idPrefix}med-name`} name="name" maxLength={200} list={`${idPrefix}clinic-medicine-list`} required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        <datalist id={`${idPrefix}clinic-medicine-list`}>
          {listNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </Field>
      <Field id={`${idPrefix}med-dose`} label="Dose (optional)">
        <Input id={`${idPrefix}med-dose`} name="dose" maxLength={120} />
      </Field>
      <Field id={`${idPrefix}med-kind`} label="Type">
        <Select id={`${idPrefix}med-kind`} name="kind" defaultValue={defaultKind}>
          <option value="prescription">Prescription</option>
          <option value="supplement">Supplement</option>
        </Select>
      </Field>
      <Field id={`${idPrefix}med-pharmacy`} label="Pharmacy (optional)">
        <Input id={`${idPrefix}med-pharmacy`} name="pharmacy" maxLength={200} />
      </Field>
      <Field id={`${idPrefix}med-start`} label="Supply starts">
        <Input id={`${idPrefix}med-start`} name="startDate" type="date" defaultValue={today} required />
      </Field>
      <Field id={`${idPrefix}med-days`} label="Supply lasts (days)">
        <Input id={`${idPrefix}med-days`} name="supplyDays" type="number" min={1} max={730} defaultValue={30} required />
      </Field>
      <div className="sm:col-span-2">
        <MedicineInfoBox name={name} current={current} allergies={allergies} />
      </div>
      <div className="sm:col-span-2">
        <Field id={`${idPrefix}med-instructions`} label="Instructions (optional)">
          <Input id={`${idPrefix}med-instructions`} name="instructions" maxLength={500} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <div>
        <Button type="submit" size="sm" loading={pending}>
          Add medicine
        </Button>
      </div>
    </form>
  );
}

/** Renew a supply, or pause, stop or restart a medicine. */
export function ChangeMedicationForm({
  patientId,
  medication,
}: {
  patientId: string;
  medication: { id: string; name: string; status: "active" | "paused" | "stopped"; startDate: string; supplyDays: number };
}) {
  const [state, action, pending] = useActionState(changeMedication, initial);
  const id = medication.id;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end" key={state.sentAt ?? id}>
      <input type="hidden" name="patientId" value={patientId} />
      <input type="hidden" name="medicationId" value={id} />
      <Field id={`status-${id}`} label="Status">
        <Select id={`status-${id}`} name="status" defaultValue={medication.status}>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="stopped">Stopped</option>
        </Select>
      </Field>
      <Field id={`start-${id}`} label="Supply starts">
        <Input id={`start-${id}`} name="startDate" type="date" defaultValue={medication.startDate} max="2100-12-31" required />
      </Field>
      <Field id={`days-${id}`} label="Days">
        <Input id={`days-${id}`} name="supplyDays" type="number" min={1} max={730} defaultValue={medication.supplyDays} required />
      </Field>
      <div>
        <Button type="submit" size="sm" variant="outline" loading={pending} aria-label={`Save ${medication.name}`}>
          Save
        </Button>
      </div>
      {state.error || state.saved ? (
        <div className="sm:col-span-4">
          <FormMessage state={state} />
        </div>
      ) : null}
      <p className="type-small text-content-muted sm:col-span-4">To renew a supply, or bridge it until the next visit, set the day the new supply starts and how long it lasts. A bridging supply is up to two months, and the length is yours to choose.</p>
    </form>
  );
}

export function AddListMedicineForm() {
  const [state, action, pending] = useActionState(addListMedicine, initial);
  return (
    <form action={action} className="flex flex-col gap-4" key={state.sentAt ?? "list"}>
      <Field id="list-name" label="Medicine">
        <Input id="list-name" name="name" maxLength={120} required />
      </Field>
      <label className="type-body flex items-center gap-2">
        <input type="checkbox" name="weightLoss" className="size-4 accent-secondary" />
        A weight-loss medicine (asks the weight and side-effect questions)
      </label>
      <FormMessage state={state} />
      <div>
        <Button type="submit" size="sm" loading={pending}>
          Add to the list
        </Button>
      </div>
    </form>
  );
}

export function ListMedicineToggle({ medicineId, name, archived }: { medicineId: string; name: string; archived: boolean }) {
  const [state, action, pending] = useActionState(setListMedicineArchived, initial);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="medicineId" value={medicineId} />
      <input type="hidden" name="archived" value={archived ? "false" : "true"} />
      <Button type="submit" size="sm" variant="ghost" loading={pending} aria-label={archived ? `Put ${name} back on the list` : `Take ${name} off the list`}>
        {archived ? "Put back" : "Take off the list"}
      </Button>
      {state.error ? <span className="type-small text-status-danger">{state.error}</span> : null}
    </form>
  );
}
