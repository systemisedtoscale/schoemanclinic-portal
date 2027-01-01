"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/form-dialog";
import { recordResearchChoice, setResearchChoice, type ConsentFormState } from "@/lib/consents/actions";
import { RESEARCH_INTRO, RESEARCH_OPTIONS, type ResearchChoice } from "@/lib/consents/research";

const initial: ConsentFormState = {};

/** The research choices as radio buttons, each with what it means. Nothing is chosen for the person. */
export function ResearchOptions({ offered, current = null, legend = "Your choice" }: { offered: readonly ResearchChoice[]; current?: ResearchChoice | null; legend?: string }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="type-small mb-2 text-content-muted">
        {legend}
        <span aria-hidden> *</span>
        <span className="sr-only"> (required)</span>
      </legend>
      {offered.map((choice) => (
        <label key={choice} className="type-body flex items-start gap-2">
          <input type="radio" name="researchChoice" value={choice} required defaultChecked={current === choice} className="mt-1 size-4 shrink-0 accent-secondary" />
          <span>
            {RESEARCH_OPTIONS[choice].title}
            <span className="type-small block text-content-muted">{RESEARCH_OPTIONS[choice].description}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** On the patient's privacy page. */
export function ResearchChoiceForm({ patientId, offered, current }: { patientId: string; offered: readonly ResearchChoice[]; current: ResearchChoice | null }) {
  const [state, action, pending] = useActionState(setResearchChoice, initial);
  return (
    <form action={action} className="flex flex-col items-start gap-4">
      <input type="hidden" name="patientId" value={patientId} />
      <ResearchOptions offered={offered} current={current} />
      <Button type="submit" size="sm" loading={pending}>
        Save my choice
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

/** For the clinician the patient told in person. */
export function RecordResearchChoice({ patientId, offered }: { patientId: string; offered: readonly ResearchChoice[] }) {
  return (
    <FormDialog
      label="Record their choice"
      ariaLabel="Record the patient's research choice"
      title="Research choice"
      description="Record what the patient told you in person, after reading them the options. Your name and the date are kept with it. The patient is not sent a message, and can change it on their privacy page."
      submitLabel="Record choice"
      action={recordResearchChoice}
    >
      <input type="hidden" name="patientId" value={patientId} />
      <p className="type-small text-content-muted">Read to the patient: {RESEARCH_INTRO}</p>
      <ResearchOptions offered={offered} legend="What the patient chose" />
    </FormDialog>
  );
}
