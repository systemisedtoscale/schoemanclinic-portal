"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { resetTwoFactor, setTeamMemberSuspended, type GmcFormState } from "@/lib/team/actions";

const initial: GmcFormState = {};

/** Switch a team member's account off when they leave, or back on. */
export function MemberSwitch({ userId, name, suspended }: { userId: string; name: string; suspended: boolean }) {
  const [state, action, pending] = useActionState(setTeamMemberSuspended, initial);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="suspend" value={suspended ? "no" : "yes"} />
      <ConfirmButton
        size="sm"
        variant={suspended ? "outline" : "ghost"}
        loading={pending}
        aria-label={`${suspended ? "Switch back on" : "Switch off"}: ${name}`}
        confirmTitle={suspended ? `Switch ${name} back on?` : `Switch ${name} off?`}
        confirmText={
          suspended
            ? "They can sign in again with their own password."
            : "They can no longer sign in, and their Google Calendar access is withdrawn. Everything they wrote stays on the records, in their name."
        }
        confirmLabel={suspended ? "Switch on" : "Switch off"}
        confirmVariant={suspended ? "primary" : "destructive"}
      >
        {suspended ? "Switch back on" : "Switch off"}
      </ConfirmButton>
      {state.error || state.saved ? <FormMessage state={state} /> : null}
    </form>
  );
}

/** For a lost or changed phone: removes the colleague's authenticator app so they can set up a new one. */
export function ResetTwoFactorButton({ userId, name }: { userId: string; name: string }) {
  const [state, action, pending] = useActionState(resetTwoFactor, initial);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="userId" value={userId} />
      <ConfirmButton
        size="sm"
        variant="ghost"
        loading={pending}
        aria-label={`Reset two-factor sign-in: ${name}`}
        confirmTitle={`Reset two-factor sign-in for ${name}?`}
        confirmText="Do this only when you have spoken to them yourself. Until they set up a new app, their password is the only check on their account."
        confirmLabel="Reset"
        confirmVariant="destructive"
      >
        Reset two-factor
      </ConfirmButton>
      {state.error || state.saved ? <FormMessage state={state} /> : null}
    </form>
  );
}
