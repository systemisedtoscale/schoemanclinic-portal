"use client";

import { useActionState, useId } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Field } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { showSaved } from "@/components/ui/saved-notice";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cancelCheckIn, scheduleCheckIn, type CheckInState } from "@/lib/check-ins/actions";
import { CHECK_IN_MAX, CHECK_IN_WEEKS } from "@/lib/check-ins/constants";
import { saveReferrer } from "@/lib/referrers/actions";

export function ScheduleCheckIn({ patientId }: { patientId: string }) {
  const id = useId();
  return (
    <FormDialog
      label="Schedule a check-in"
      title="Schedule a check-in"
      description="Your message is emailed to the patient on the day, with your name at the end, or to their guardian if they have no email of their own. If they use WhatsApp, a short note there says you are checking in, without your message."
      submitLabel="Schedule"
      action={scheduleCheckIn}
    >
      <input type="hidden" name="patientId" value={patientId} />
      <Field id={`${id}-weeks`} label="Send in">
        <Select id={`${id}-weeks`} name="weeks" defaultValue="2">
          {CHECK_IN_WEEKS.map((w) => (
            <option key={w} value={w}>
              {w === 1 ? "1 week" : `${w} weeks`}
            </option>
          ))}
        </Select>
      </Field>
      <Field required id={`${id}-body`} label="Message" hint="For example, ask how they are feeling since you last spoke. Leave out medicine names, results and diagnoses. It cannot be edited once scheduled, but you can cancel it and write another.">
        <Textarea id={`${id}-body`} name="body" required maxLength={CHECK_IN_MAX} rows={7} />
      </Field>
    </FormDialog>
  );
}

export function CancelCheckIn({ checkInId, day }: { checkInId: string; day: string }) {
  const [state, action, pending] = useActionState<CheckInState, FormData>(async (previous, formData) => {
    const path = window.location.pathname;
    const next = await cancelCheckIn(previous, formData);
    // The row loses its button, so the result shows at the top of the page.
    if (next.saved) showSaved(next.saved, path);
    return next;
  }, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="id" value={checkInId} />
      <ConfirmButton variant="outline" size="sm" loading={pending} aria-label={`Cancel the check-in for ${day}`} confirmTitle="Cancel this check-in?" confirmText={`The message for ${day} will not be sent.`} confirmLabel="Cancel the check-in" confirmVariant="destructive">
        Cancel
      </ConfirmButton>
      {state.error ? <FormMessage state={{ error: state.error }} /> : null}
    </form>
  );
}

export function EditReferrer({ patientId, patient, source }: { patientId: string; patient: string; source: string }) {
  const id = useId();
  return (
    <FormDialog label={patient || source ? "Change" : "Add who referred them"} ariaLabel={patient || source ? "Change who referred them" : undefined} title="Who referred this patient?" description="Seen by the clinic team only. The patient is not told." submitLabel="Save" action={saveReferrer}>
      <input type="hidden" name="patientId" value={patientId} />
      <Field id={`${id}-patient`} label="Another patient" hint="Their clinic reference, or their full name.">
        <Input id={`${id}-patient`} name="patient" defaultValue={patient} maxLength={200} autoComplete="off" />
      </Field>
      <Field id={`${id}-source`} label="Or another source" hint="For example a GP, a friend who is not a patient, or a podcast.">
        <Input id={`${id}-source`} name="source" defaultValue={source} maxLength={200} autoComplete="off" />
      </Field>
    </FormDialog>
  );
}
