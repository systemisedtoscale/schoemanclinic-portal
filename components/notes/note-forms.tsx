"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { archiveDraft, createNote, signNote, updateNote, type NoteFormState } from "@/lib/notes/actions";
import { NO_OPTIONS, OPTION_CHECKS, type TreatmentOptions } from "@/lib/notes/options";
import { NOTE_GROUPS, type NoteSections } from "@/lib/notes/structure";

const initial: NoteFormState = {};

function Fields({ idPrefix, title, sections, options }: { idPrefix: string; title: string; sections: NoteSections; options: TreatmentOptions }) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-title`}>Title</Label>
        <Input id={`${idPrefix}-title`} name="title" defaultValue={title} maxLength={200} required placeholder="Initial consultation" />
      </div>
      {/* The note in sections, as in Dr Schoeman's template: the same questions for every patient. */}
      {NOTE_GROUPS.map((group) => {
        const filled = group.fields.some((f) => sections[f.key]);
        const startOpen = filled || group.key === "problem" || group.key === "presenting" || group.key === "plan";
        return (
          <details key={group.key} open={startOpen} className="rounded-card border border-surface-border bg-surface-raised">
            <summary className="type-card-title cursor-pointer px-4 py-3">{group.title}</summary>
            <div className="flex flex-col gap-4 border-t border-surface-border p-4">
              {group.fields.map((field) => (
                <div key={field.key} className="flex flex-col gap-1.5">
                  <Label htmlFor={`${idPrefix}-${field.key}`} className={group.fields.length === 1 ? "sr-only" : undefined}>
                    {field.label}
                  </Label>
                  {field.hint ? (
                    <span id={`${idPrefix}-${field.key}-hint`} className="type-small -mt-1 text-content-muted">
                      {field.hint}
                    </span>
                  ) : null}
                  {field.single ? (
                    <Input id={`${idPrefix}-${field.key}`} name={`s_${field.key}`} defaultValue={sections[field.key] ?? ""} maxLength={10000} aria-describedby={field.hint ? `${idPrefix}-${field.key}-hint` : undefined} />
                  ) : (
                    <Textarea
                      id={`${idPrefix}-${field.key}`}
                      name={`s_${field.key}`}
                      defaultValue={sections[field.key] ?? ""}
                      maxLength={10000}
                      aria-describedby={field.hint ? `${idPrefix}-${field.key}-hint` : undefined}
                      className={field.key === "further_notes" || group.fields.length === 1 ? "min-h-32" : "min-h-16"}
                    />
                  )}
                </div>
              ))}
            </div>
          </details>
        );
      })}
      <fieldset className="flex flex-col gap-2">
        <legend className="type-eyebrow mb-1 text-content-muted">Treatment options (for audit)</legend>
        {OPTION_CHECKS.map(([key, , label]) => (
          <label key={key} className="type-body flex items-center gap-2">
            <input type="checkbox" name={key} defaultChecked={options[key]} className="size-4 accent-secondary" />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-options`}>Options offered (optional)</Label>
        <Textarea id={`${idPrefix}-options`} name="optionsOffered" defaultValue={options.optionsOffered ?? ""} maxLength={5000} />
      </div>
    </>
  );
}

/** A new draft note. */
export function NewNoteForm({ patientId }: { patientId: string }) {
  const [state, action, pending] = useActionState(createNote, initial);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="patientId" value={patientId} />
      <Fields idPrefix="new-note" title="" sections={{}} options={NO_OPTIONS} />
      <FormMessage state={state} />
      <div>
        <Button type="submit" loading={pending}>
          Save draft
        </Button>
      </div>
    </form>
  );
}

/** The author's own draft: edit, sign or discard. */
export function DraftForm({
  patientId,
  noteId,
  title,
  body,
  options,
  sections,
}: {
  patientId: string;
  noteId: string;
  title: string;
  body: string;
  options: TreatmentOptions;
  /** Null for a draft from before sections, or a recorded call: its text goes into Further notes to work from. */
  sections: NoteSections | null;
}) {
  const [saveState, saveAction, saving] = useActionState(updateNote, initial);
  const [signState, signAction, signing] = useActionState(signNote, initial);
  const [discardState, discardAction, discarding] = useActionState(archiveDraft, initial);
  const state = signState.error || signState.saved ? signState : discardState.error || discardState.saved ? discardState : saveState;
  return (
    <div className="flex flex-col gap-4">
      <form action={saveAction} className="flex flex-col gap-4">
        <input type="hidden" name="patientId" value={patientId} />
        <input type="hidden" name="noteId" value={noteId} />
        <Fields idPrefix={`draft-${noteId}`} title={title} sections={sections && Object.keys(sections).length ? sections : { further_notes: body }} options={options} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" loading={saving}>
            Save draft
          </Button>
          {/* Signs exactly what is on screen: the action saves this text first. */}
          <ConfirmButton
            formAction={signAction}
            loading={signing}
            confirmTitle="Sign this note?"
            confirmText="Once signed it is final: nobody can change or correct it."
          >
            Sign and lock
          </ConfirmButton>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        <form action={discardAction}>
          <input type="hidden" name="patientId" value={patientId} />
          <input type="hidden" name="noteId" value={noteId} />
          <ConfirmButton
            variant="destructive"
            loading={discarding}
            confirmTitle="Discard this draft?"
            confirmText="It is kept in the record's history but no longer shown."
          >
            Discard draft
          </ConfirmButton>
        </form>
      </div>
      <p className="type-small text-content-muted">Signing saves what is on screen and makes it final. Nobody can change or correct a signed note.</p>
      <FormMessage state={state} />
    </div>
  );
}
