"use client";

import { Field } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/form-dialog";
import { Textarea } from "@/components/ui/textarea";
import { declineLibraryVersion } from "@/lib/library/actions";

export function DeclineButton({ id, submittedAt }: { id: string; submittedAt: string }) {
  return (
    <FormDialog label="Decline" title="Decline this?" description="It goes back to its author with your reason. What the team reads does not change." submitLabel="Decline" variant="destructive" action={declineLibraryVersion}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="submittedAt" value={submittedAt} />
      <Field id="decline-reason" label="Reason" required>
        <Textarea id="decline-reason" name="reason" rows={3} maxLength={500} required />
      </Field>
    </FormDialog>
  );
}
