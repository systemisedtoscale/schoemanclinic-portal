"use client";

import { useActionState } from "react";
import Link from "next/link";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { showSaved } from "@/components/ui/saved-notice";
import type { ReferralPrompt } from "@/lib/data/referral-prompts";
import { dismissReferralPrompt, type PromptState } from "@/lib/letters/prompt-actions";
import { SPECIALITIES } from "@/lib/letters/specialities";

function Prompt({ patientId, prompt }: { patientId: string; prompt: ReferralPrompt }) {
  const { label } = SPECIALITIES[prompt.speciality];
  const [state, action, pending] = useActionState<PromptState, FormData>(async (previous, formData) => {
    const path = window.location.pathname;
    const next = await dismissReferralPrompt(previous, formData);
    // The row goes, so the result shows at the top of the page.
    if (next.saved) showSaved(next.saved, path);
    return next;
  }, {});
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="type-body">A referral to {label} was mentioned</span>
        <span className="type-small text-content-muted">{prompt.noteTitle}</span>
      </div>
      <div className="flex flex-col items-end gap-2">
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href={`/clinic/patients/${patientId}/letters?kind=referral&prompt=${prompt.id}`} aria-label={`Start a referral letter to ${label}`}>
              Start the letter
            </Link>
          </Button>
          <form action={action}>
            <input type="hidden" name="promptId" value={prompt.id} />
            <Button type="submit" variant="outline" size="sm" loading={pending} aria-label={`Dismiss the referral to ${label}`}>
              Dismiss
            </Button>
          </form>
        </div>
        {state.error ? <FormMessage state={{ error: state.error }} /> : null}
      </div>
    </li>
  );
}

/** Referrals noticed in recorded calls, for a doctor to start or dismiss. Nothing is written or sent from here. */
export function ReferralPrompts({ patientId, prompts }: { patientId: string; prompts: ReferralPrompt[] }) {
  if (prompts.length === 0) return null;
  return (
    <Card id="referral-prompts" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>Referrals mentioned</CardTitle>
        <p className="type-small text-content-muted">Noticed in a recorded call, so it may be wrong. No letter is written until you start one, and none is sent until you sign it.</p>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y divide-surface-border">
          {prompts.map((prompt) => (
            <Prompt key={prompt.id} patientId={patientId} prompt={prompt} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
