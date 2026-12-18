"use client";

import { useActionState } from "react";

import { ConfirmButton } from "@/components/ui/confirm-button";
import { tagLapsedPatients, type TagState } from "@/lib/pipeline/actions";

/** Tags the patients not seen for six months in GoHighLevel, where its workflow invites them to book. */
export function TagLapsedButton({ count }: { count: number }) {
  const [state, action, pending] = useActionState(tagLapsedPatients, {} as TagState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <ConfirmButton
        variant="secondary"
        size="sm"
        loading={pending}
        disabled={count === 0}
        confirmTitle={`Invite ${count} ${count === 1 ? "patient" : "patients"} to book?`}
        confirmText="Each is tagged in GoHighLevel, whose workflow sends the invitation. Patients who chose not to hear from the clinic, or with no GoHighLevel contact, are left out. It is written to the activity log."
        confirmLabel="Send invitations"
      >
        Send invitations through GoHighLevel
      </ConfirmButton>
      <span className="type-small text-content-muted" role="status">
        {state.error ?? state.done ?? ""}
      </span>
    </form>
  );
}
