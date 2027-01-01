"use client";

import * as React from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { saveLibraryVersion, type LibraryFormState } from "@/lib/library/actions";
import { LIBRARY_KINDS, LIBRARY_SECTIONS, MAX_LIBRARY_CHARS, SECTION_KEYS } from "@/lib/library/sections";

const initial: LibraryFormState = {};

export type LibraryDraft = { title: string; kind: string; body: string; tags: string[]; source: string | null; useForAi: boolean };

/**
 * Write a document, or a new version of one. It is saved as a draft or sent for approval; what the team reads
 * does not change until it is approved.
 */
export function LibraryForm({
  draft,
  versionId,
  document,
  approves,
}: {
  draft?: LibraryDraft;
  /** The draft or declined version being changed. */
  versionId?: string;
  /** The document this is a new version of, and its version on screen. */
  document?: { id: string; versionNo: number };
  approves: boolean;
}) {
  const [state, action, pending] = React.useActionState(saveLibraryVersion, initial);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        // Sent by hand, so a refused form keeps what was typed.
        event.preventDefault();
        const formData = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        React.startTransition(() => action(formData));
      }}
    >
      {versionId ? <input type="hidden" name="id" value={versionId} /> : null}
      {document ? (
        <>
          <input type="hidden" name="documentId" value={document.id} />
          <input type="hidden" name="basedOn" value={document.versionNo} />
        </>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lib-title" label="Title" required>
          <Input id="lib-title" name="title" defaultValue={draft?.title} maxLength={200} required />
        </Field>
        <Field id="lib-kind" label="Section and kind" required>
          <Select id="lib-kind" name="kind" defaultValue={draft?.kind ?? "protocol"}>
            {SECTION_KEYS.map((section) => (
              <optgroup key={section} label={LIBRARY_SECTIONS[section].label}>
                {LIBRARY_SECTIONS[section].kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {LIBRARY_KINDS[kind]}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field id="lib-tags" label="Tags, separated by commas">
          <Input id="lib-tags" name="tags" defaultValue={draft?.tags.join(", ")} maxLength={400} />
        </Field>
        <Field id="lib-source" label="Source (a reference, link or author)">
          <Input id="lib-source" name="source" defaultValue={draft?.source ?? ""} maxLength={500} />
        </Field>
      </div>
      <Field
        id="lib-body"
        label="Text"
        required
        hint="For a handbook, start each chapter's heading with # and a space, and headings within it with ## or ###. They become the contents list. Use - for a list and **two stars** for bold."
      >
        <Textarea id="lib-body" name="body" defaultValue={draft?.body} rows={20} maxLength={MAX_LIBRARY_CHARS} required />
      </Field>
      <label className="type-body flex items-start gap-3">
        <input type="checkbox" name="useForAi" defaultChecked={draft?.useForAi ?? true} className="mt-1 size-4 shrink-0 accent-secondary" />
        Once approved, the assistant may use this in letter drafts and answers.
      </label>
      <label className="type-body flex items-start gap-3">
        <input type="checkbox" name="deidentified" required className="mt-1 size-4 shrink-0 accent-secondary" />
        No patient can be identified from this: names, dates of birth, addresses, contact details and clinic references are removed. Once approved, the whole team can read it.
      </label>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" name="intent" value="submit" loading={pending}>
          Send for approval
        </Button>
        <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending}>
          Save as draft
        </Button>
        {approves ? (
          <Button type="submit" name="intent" value="approve" variant="outline-bronze" disabled={pending}>
            Approve and publish to the team
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** One button that asks first, then acts on one document, version or paper. */
export function LibraryActionButton({
  id,
  action: act,
  label,
  ariaLabel,
  confirmTitle,
  confirmText,
  fields,
  variant = "outline",
}: {
  id: string;
  action: (state: LibraryFormState, formData: FormData) => Promise<LibraryFormState>;
  label: string;
  ariaLabel?: string;
  confirmTitle: string;
  confirmText: string;
  /** Anything else the action needs. */
  fields?: Record<string, string>;
  variant?: "primary" | "outline" | "destructive";
}) {
  const [state, action, pending] = React.useActionState(act, initial);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="id" value={id} />
      {Object.entries(fields ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <ConfirmButton variant={variant} size="sm" loading={pending} aria-label={ariaLabel} confirmTitle={confirmTitle} confirmText={confirmText} confirmLabel={label}>
        {label}
      </ConfirmButton>
      <FormMessage state={state} />
    </form>
  );
}
