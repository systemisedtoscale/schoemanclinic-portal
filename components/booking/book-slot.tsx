"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Field } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { REASON_MAX } from "@/lib/admin-lists/constants";
import type { AppointmentFormat } from "@/lib/booking/formats";
import { bookAppointment, cancelAppointment, markNoShow, undoNoShow, type BookingFormState } from "@/lib/booking/actions";

const initial: BookingFormState = {};

/** One free time. Choosing it books it straight away, after a confirmation. */
export function BookSlotButton(props: {
  patientId: string;
  staffId: string;
  typeId: string;
  startsAt: string;
  locationId: string | null;
  format: AppointmentFormat;
  subtype: string | null;
  back: "portal" | "clinic";
  label: string;
  ariaLabel: string;
  confirmText: string;
}) {
  const [state, action, pending] = useActionState(bookAppointment, initial);
  return (
    <form action={action}>
      <input type="hidden" name="patientId" value={props.patientId} />
      <input type="hidden" name="staffId" value={props.staffId} />
      <input type="hidden" name="typeId" value={props.typeId} />
      <input type="hidden" name="startsAt" value={props.startsAt} />
      {props.locationId ? <input type="hidden" name="locationId" value={props.locationId} /> : null}
      <input type="hidden" name="format" value={props.format} />
      {props.subtype ? <input type="hidden" name="subtype" value={props.subtype} /> : null}
      <input type="hidden" name="back" value={props.back} />
      <ConfirmButton
        variant="outline"
        size="sm"
        loading={pending}
        aria-label={props.ariaLabel}
        confirmTitle="Book this appointment?"
        confirmText={props.confirmText}
        confirmLabel="Book"
      >
        {props.label}
      </ConfirmButton>
      {state.error ? <FormMessage state={state} /> : null}
    </form>
  );
}

/** Asks first, with room for a reason the office sees and the patient does not. */
export function CancelAppointmentButton({ appointmentId, patientId, label }: { appointmentId: string; patientId: string; label: string }) {
  const reasonId = `cancel-reason-${appointmentId}`;
  return (
    <FormDialog
      variant="destructive"
      label="Cancel appointment"
      ariaLabel={`Cancel appointment: ${label}`}
      title={`Cancel ${label}?`}
      description="A message goes to the patient where their choices allow. It does not give the reason."
      submitLabel="Cancel appointment"
      action={cancelAppointment}
    >
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <input type="hidden" name="patientId" value={patientId} />
      <Field id={reasonId} label="Reason (optional)" hint="For the office, such as away that week. Keep clinical detail in the notes.">
        <Input id={reasonId} name="reason" maxLength={REASON_MAX} autoComplete="off" />
      </Field>
    </FormDialog>
  );
}

/** The patient did not come. It asks first, because the visit then shows as a no-show on their record. */
export function NoShowButton({ appointmentId, patientId, label }: { appointmentId: string; patientId: string; label: string }) {
  const [state, action, pending] = useActionState(markNoShow, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <input type="hidden" name="patientId" value={patientId} />
      <div>
        <ConfirmButton
          variant="outline"
          loading={pending}
          aria-label={`Mark as did not attend: ${label}`}
          confirmTitle="Mark as did not attend?"
          confirmText="The visit shows as a no-show on the diary and the patient's record. A visit that has ended and is not marked counts as completed. A PA or an admin can put this right."
          confirmLabel="Mark as did not attend"
        >
          Did not attend
        </ConfirmButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** A PA or admin puts a wrong no-show right. The visit goes back to counting as attended. */
export function UndoNoShowButton({ appointmentId, patientId, label }: { appointmentId: string; patientId: string; label: string }) {
  const [state, action, pending] = useActionState(undoNoShow, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <input type="hidden" name="patientId" value={patientId} />
      <div>
        <ConfirmButton
          variant="outline"
          loading={pending}
          aria-label={`Remove no-show: ${label}`}
          confirmTitle="Remove the no-show?"
          confirmText="The visit no longer shows as a no-show. It counts as attended again."
          confirmLabel="Remove no-show"
        >
          Remove no-show
        </ConfirmButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
