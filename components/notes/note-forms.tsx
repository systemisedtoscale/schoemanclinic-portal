"use client";

import * as React from "react";
import { useActionState } from "react";
import { Check, Plus, X } from "lucide-react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { fillDraftFromTranscript } from "@/lib/ai/note-actions";
import { archiveDraft, createAndSignNote, createNote, signNote, updateNote, type NoteFormState } from "@/lib/notes/actions";
import { NO_OPTIONS, OPTION_CHECKS, type TreatmentOptions } from "@/lib/notes/options";
import {
  BLOODS_REQUIRED,
  FASTING,
  FOLLOW_UP_IN,
  HORMONE_WINDOW,
  MARKERS,
  NOTE_GROUPS,
  readAdminTasks,
  TASK_WHO,
  type AdminTask,
  type NoteField,
  type NoteSections,
  fieldsFor,
} from "@/lib/notes/structure";
import { cn } from "@/lib/utils";

const initial: NoteFormState = {};
const FILL_CONFIRM =
  "The text of the call goes to Anthropic's assistant with the patient's name, date of birth, clinic reference, address, email and phone taken out first. Other people the patient names, workplaces, places, other doctors, health details about someone else and numbers said aloud in words are not taken out, so the text is reduced, not anonymous. Save the draft first: unsaved changes are lost. The assistant fills only empty boxes, from what was said. Check each one, then sign.";

export type NoteAppointment = { id: string; label: string };
/** Which shortcuts the person may use: each opens in a new tab, so the note being written is kept. */
export type NoteShortcuts = { orderLabs: boolean; book: boolean; prescribe: boolean };

const SIGN_CONFIRM = "Once signed it is final: nobody can change or correct it. Admin tasks go to GoHighLevel.";
const SIGN_HINT = "Signing saves what is on screen and makes it final. Nobody can change or correct a signed note.";

function Shortcuts({ patientId, shortcuts }: { patientId: string; shortcuts: NoteShortcuts }) {
  const links = [
    shortcuts.orderLabs ? { href: `/clinic/patients/${patientId}/order`, label: "Order bloods" } : null,
    shortcuts.book ? { href: `/clinic/patients/${patientId}/book`, label: "Book follow-up" } : null,
    shortcuts.prescribe ? { href: `/clinic/patients/${patientId}?add=medicine`, label: "Write prescription" } : null,
  ].filter((l): l is { href: string; label: string } => l !== null);
  if (links.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-surface-sunken px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="type-small text-content-muted">Shortcuts:</span>
        {links.map((l) => (
          <a key={l.href} href={l.href} target="_blank" rel="noopener" className="type-small rounded-control border border-surface-border bg-surface-raised px-2.5 py-1 text-content no-underline hover:border-secondary-border">
            {l.label}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ))}
      </div>
      <span className="type-small text-content-muted">Opens in a new tab; your note here is kept.</span>
    </div>
  );
}

function FieldBox({ idPrefix, field, value, big }: { idPrefix: string; field: NoteField; value: string; big?: boolean }) {
  const id = `${idPrefix}-${field.key}`;
  const props = { id, name: `s_${field.key}`, defaultValue: value, maxLength: 10000 };
  return field.single ? (
    <Input {...props} placeholder={field.hint} aria-label={field.label} />
  ) : (
    <Textarea {...props} placeholder={big ? field.hint : undefined} aria-describedby={big || !field.hint ? undefined : `${id}-hint`} className={big ? "min-h-36" : "min-h-16"} />
  );
}

/** The follow-up and bloods brief: on signing, the bloods and the follow-up booking become admin tasks. */
function Brief({ idPrefix, sections }: { idPrefix: string; sections: NoteSections }) {
  const [markers, setMarkers] = React.useState<string[]>(() => (sections.markers ? sections.markers.split(", ").filter(Boolean) : []));
  const toggle = (m: string) => setMarkers((now) => (now.includes(m) ? now.filter((x) => x !== m) : [...now, m]));
  const filled = ["follow_up_in", "bloods_required", "markers", "patient_instructions"].some((k) => sections[k]);
  const choose = (key: string, label: string, options: readonly string[], none: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${idPrefix}-${key}`}>{label}</Label>
      <Select id={`${idPrefix}-${key}`} name={`s_${key}`} defaultValue={sections[key] ?? ""}>
        <option value="">{none}</option>
        {[...new Set([...options, ...(sections[key] && !options.includes(sections[key]) ? [sections[key]] : [])])].map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    </div>
  );
  return (
    <details open={filled} className="group">
      <summary className="type-body cursor-pointer text-secondary">Add a follow-up and bloods brief</summary>
      <div className="mt-3 flex flex-col gap-4 rounded-card border border-surface-border p-4">
        <div className="grid gap-4 md:grid-cols-2">
          {choose("follow_up_in", "Follow up in", FOLLOW_UP_IN, "Not set")}
          {choose("bloods_required", "Bloods required", BLOODS_REQUIRED, "No")}
          {choose("fasting", "Fasting", FASTING, "Not set")}
          {choose("hormone_window", "Hormone timing", HORMONE_WINDOW, "Not set")}
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="type-small mb-1 text-content-muted">Markers</legend>
          <input type="hidden" name="s_markers" value={markers.join(", ")} />
          <div className="flex flex-wrap gap-1.5">
            {MARKERS.map((m) => {
              const on = markers.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(m)}
                  className={cn(
                    "type-small cursor-pointer rounded-control border px-2.5 py-1 transition-colors duration-150 ease-out",
                    on ? "border-secondary bg-secondary text-secondary-content" : "border-surface-border bg-surface-raised text-content hover:border-secondary-border",
                  )}
                >
                  {on ? <Check className="mr-1 inline size-3.5" aria-hidden /> : null}
                  {m}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-patient_instructions`}>Instructions for the patient</Label>
          <Textarea id={`${idPrefix}-patient_instructions`} name="s_patient_instructions" defaultValue={sections.patient_instructions ?? ""} maxLength={10000} className="min-h-16" />
        </div>
        <p className="type-small text-content-muted">When the note is signed, booking the follow-up and arranging the bloods become admin tasks, and the linked appointment&apos;s follow-up steps show them.</p>
      </div>
    </details>
  );
}

type TaskRow = { task: string; who: AdminTask["who"]; due: string };

/** Admin tasks for this consult: sent to GoHighLevel when the note is signed, so they show on the admin dashboard. */
function AdminTasks({ idPrefix, tasks: start, today }: { idPrefix: string; tasks: AdminTask[]; today: string }) {
  const [rows, setRows] = React.useState<TaskRow[]>(start);
  const set = (i: number, change: Partial<TaskRow>) => setRows((now) => now.map((r, j) => (j === i ? { ...r, ...change } : r)));
  const value = JSON.stringify(rows.filter((r) => r.task.trim()).map((r) => ({ ...r, task: r.task.trim() })));
  return (
    <details open={start.length > 0}>
      <summary className="type-body cursor-pointer text-secondary">Admin tasks for this consultation</summary>
      <div className="mt-3 flex flex-col gap-3 rounded-card border border-surface-border p-4">
        <input type="hidden" name="adminTasks" value={value} />
        <p className="type-small text-content-muted">Admin only, with no clinical detail: they go to GoHighLevel as tasks when the note is signed.</p>
        {rows.map((r, i) => (
          <div key={i} role="group" aria-label={`Task ${i + 1}`} className="grid gap-2 md:grid-cols-[1fr_9rem_10rem_auto] md:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-task-${i}`}>Task</Label>
              <Input id={`${idPrefix}-task-${i}`} value={r.task} maxLength={200} onChange={(e) => set(i, { task: e.target.value })} placeholder="Send the welcome pack" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-task-who-${i}`}>Who</Label>
              <Select id={`${idPrefix}-task-who-${i}`} value={r.who} onChange={(e) => set(i, { who: e.target.value as TaskRow["who"] })}>
                {TASK_WHO.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-task-due-${i}`}>Due</Label>
              <Input id={`${idPrefix}-task-due-${i}`} type="date" min={today} value={r.due} onChange={(e) => set(i, { due: e.target.value })} />
            </div>
            <Button type="button" variant="ghost" aria-label={`Remove task ${i + 1}`} onClick={() => setRows((now) => now.filter((_, j) => j !== i))}>
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        {rows.length < 10 ? (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => setRows((now) => [...now, { task: "", who: "Reception", due: today }])}>
              <Plus className="size-4" aria-hidden />
              Add a task
            </Button>
          </div>
        ) : null}
      </div>
    </details>
  );
}

function Fields({
  idPrefix,
  title,
  sections,
  options,
  appointments,
  appointmentId,
  today,
  sex,
}: {
  idPrefix: string;
  sex: string | null;
  title: string;
  sections: NoteSections;
  options: TreatmentOptions;
  appointments: NoteAppointment[];
  appointmentId: string | null;
  today: string;
}) {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-title`}>Title</Label>
          <Input id={`${idPrefix}-title`} name="title" defaultValue={title} maxLength={200} required placeholder="Initial consultation" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-appointment`}>Linked appointment</Label>
          <Select id={`${idPrefix}-appointment`} name="appointmentId" defaultValue={appointmentId ?? ""}>
            <option value="">None</option>
            {appointments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* The note in sections, as in Dr Schoeman's template: the same questions for every patient. */}
      {NOTE_GROUPS.filter((g) => !g.custom).map((group) => {
        // The fields for this patient's sex; one already holding text stays so it is never lost on saving.
        const fields = group.fields.filter((f) => fieldsFor(group, sex).includes(f) || sections[f.key]);
        const single = fields.length === 1;
        return (
          <section key={group.key} aria-labelledby={`${idPrefix}-${group.key}-heading`} className="mt-4 flex flex-col gap-3">
            <h3 id={`${idPrefix}-${group.key}-heading`} className="type-card-title">
              {group.title}
              {group.aside ? <span className="type-small ml-2 text-content-muted">{group.aside}</span> : null}
            </h3>
            {single && group.key !== "problem" ? (
              <>
                <Label htmlFor={`${idPrefix}-${fields[0]!.key}`} className="sr-only">
                  {fields[0]!.label}
                </Label>
                <FieldBox idPrefix={idPrefix} field={fields[0]!} value={sections[fields[0]!.key] ?? ""} big />
              </>
            ) : (
              <div className={cn("grid gap-x-4 gap-y-4", !single && "md:grid-cols-2")}>
                {fields.map((field) => (
                  <div key={field.key} className={cn("flex flex-col gap-1", field.wide && "md:col-span-2")}>
                    <Label htmlFor={`${idPrefix}-${field.key}`}>{field.label}</Label>
                    {field.hint && !field.single ? (
                      <span id={`${idPrefix}-${field.key}-hint`} className="type-small text-content-muted">
                        {field.hint}
                      </span>
                    ) : null}
                    <FieldBox idPrefix={idPrefix} field={field} value={sections[field.key] ?? ""} />
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}

      <fieldset className="mt-4 flex flex-col gap-2">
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

      <div className="flex flex-col gap-2">
        <AdminTasks idPrefix={idPrefix} tasks={readAdminTasks(sections.admin_tasks)} today={today} />
        <Brief idPrefix={idPrefix} sections={sections} />
      </div>
      <p className="type-small text-content-muted">Using a scribe tool? Paste its structured note into these fields.</p>
    </>
  );
}

/** A new consultation note: save it as a draft, or sign it straight away. */
export function NewNoteForm({
  patientId,
  appointments,
  defaultAppointmentId,
  shortcuts,
  today,
  sex,
  prefill = {},
  prefillNote,
}: {
  patientId: string;
  sex: string | null;
  appointments: NoteAppointment[];
  defaultAppointmentId: string | null;
  shortcuts: NoteShortcuts;
  today: string;
  /** Boxes already filled, from the patient's questionnaire. */
  prefill?: NoteSections;
  prefillNote?: string;
}) {
  const [saveState, saveAction, saving] = useActionState(createNote, initial);
  const [signState, signAction, signing] = useActionState(createAndSignNote, initial);
  const state = signState.error || signState.saved ? signState : saveState;
  return (
    <form action={saveAction} className="flex flex-col gap-4">
      <input type="hidden" name="patientId" value={patientId} />
      <Shortcuts patientId={patientId} shortcuts={shortcuts} />
      {prefillNote ? <p className="type-small rounded-card border border-surface-border bg-surface-raised p-5 text-content-muted">{prefillNote}</p> : null}
      <Fields idPrefix="new-note" sex={sex} title="" sections={prefill} options={NO_OPTIONS} appointments={appointments} appointmentId={defaultAppointmentId} today={today} />
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" loading={saving}>
          Save draft
        </Button>
        <ConfirmButton formAction={signAction} loading={signing} confirmTitle="Sign this note?" confirmText={SIGN_CONFIRM}>
          Sign note
        </ConfirmButton>
      </div>
      <p className="type-small text-content-muted">{SIGN_HINT}</p>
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
  appointments,
  appointmentId,
  shortcuts,
  today,
  sex,
  canFill = false,
}: {
  /** Doctors, nurses and longevity coaches only: the assistant log refuses everyone else. */
  canFill?: boolean;
  patientId: string;
  sex: string | null;
  noteId: string;
  title: string;
  body: string;
  options: TreatmentOptions;
  /** Null for a draft from before sections, or a recorded call: its text goes into Further notes to work from. */
  sections: NoteSections | null;
  appointments: NoteAppointment[];
  appointmentId: string | null;
  shortcuts: NoteShortcuts;
  today: string;
}) {
  const [saveState, saveAction, saving] = useActionState(updateNote, initial);
  const [signState, signAction, signing] = useActionState(signNote, initial);
  const [discardState, discardAction, discarding] = useActionState(archiveDraft, initial);
  const [fillState, fillAction, filling] = useActionState(fillDraftFromTranscript, initial);
  const state = fillState.error || fillState.saved ? fillState : signState.error || signState.saved ? signState : discardState.error || discardState.saved ? discardState : saveState;
  // A draft linked to an appointment no longer in the list (long past) keeps its link.
  const hasTranscript = canFill && (sections?.further_notes ?? body).trim().length >= 200;
  const choices = appointmentId && !appointments.some((a) => a.id === appointmentId) ? [{ id: appointmentId, label: "The appointment linked earlier" }, ...appointments] : appointments;
  return (
    <div className="flex flex-col gap-4">
      <form action={saveAction} className="flex flex-col gap-4" key={JSON.stringify(sections)}>
        <input type="hidden" name="patientId" value={patientId} />
        <input type="hidden" name="noteId" value={noteId} />
        <Shortcuts patientId={patientId} shortcuts={shortcuts} />
        <Fields
          sex={sex}
          idPrefix={`draft-${noteId}`}
          title={title}
          sections={sections && Object.keys(sections).length ? sections : { further_notes: body }}
          options={options}
          appointments={choices}
          appointmentId={appointmentId}
          today={today}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" loading={saving}>
            Save draft
          </Button>
          {/* Signs exactly what is on screen: the action saves this text first. */}
          <ConfirmButton formAction={signAction} loading={signing} confirmTitle="Sign this note?" confirmText={SIGN_CONFIRM}>
            Sign note
          </ConfirmButton>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        {hasTranscript ? (
          <form action={fillAction}>
            <input type="hidden" name="patientId" value={patientId} />
            <input type="hidden" name="noteId" value={noteId} />
            <ConfirmButton variant="outline" loading={filling} confirmTitle="Fill the boxes from the call?" confirmText={FILL_CONFIRM}>
              Fill the boxes from the call
            </ConfirmButton>
          </form>
        ) : null}
        <form action={discardAction}>
          <input type="hidden" name="patientId" value={patientId} />
          <input type="hidden" name="noteId" value={noteId} />
          <ConfirmButton variant="destructive" loading={discarding} confirmTitle="Discard this draft?" confirmText="It is kept in the record's history but no longer shown.">
            Discard draft
          </ConfirmButton>
        </form>
      </div>
      <p className="type-small text-content-muted">{SIGN_HINT}</p>
      <FormMessage state={state} />
    </div>
  );
}
