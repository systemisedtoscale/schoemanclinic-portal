"use client";

import { useActionState, useId } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Field } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/form-dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addToWaitingList, recordOffer, removeFromWaitingList, saveFollowUpReminder, updateAppointmentChange, updateWaitingEntry, type ListFormState } from "@/lib/admin-lists/actions";
import {
  COMMENT_HINT,
  COMMENT_MAX,
  OUTCOME_LABEL,
  OUTCOMES,
  PRIORITIES,
  PRIORITY_LABEL,
  REASON_MAX,
  RESPONSE_LABEL,
  RESPONSES,
  WANTS,
  WANTS_LABEL,
} from "@/lib/admin-lists/constants";
import { FORMAT_LABEL, FORMATS } from "@/lib/booking/formats";
import { londonParts } from "@/lib/calendar/time";
import type { AppointmentChange, FollowUpReminder, WaitingEntry } from "@/lib/data/admin-lists";

const initial: ListFormState = {};

export type Person = { staffId: string; name: string };

function CommentField({ id, value }: { id: string; value: string | null }) {
  return (
    <Field id={id} label="Comment" hint={COMMENT_HINT}>
      <Textarea id={id} name="comment" defaultValue={value ?? ""} maxLength={COMMENT_MAX} />
    </Field>
  );
}

function PersonSelect({ id, name, people, value, none }: { id: string; name: string; people: Person[]; value: string | null; none: string }) {
  return (
    <Select id={id} name={name} defaultValue={value ?? ""}>
      <option value="">{none}</option>
      {people.map((p) => (
        <option key={p.staffId} value={p.staffId}>
          {p.name}
        </option>
      ))}
    </Select>
  );
}

type WaitingWish = Pick<WaitingEntry, "wants" | "priority" | "clinicianId" | "format" | "durationMin">;

/** What the patient is waiting for. Earlier or later only means something against a booking they have. */
function WishFields({ id, wish, clinicians, hasBooking, askLength }: { id: string; wish: WaitingWish; clinicians: Person[]; hasBooking: boolean; askLength: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={`${id}-wants`} label="Wants">
        <Select id={`${id}-wants`} name="wants" defaultValue={wish.wants}>
          {WANTS.filter((w) => hasBooking || w === "any").map((w) => (
            <option key={w} value={w}>
              {WANTS_LABEL[w]}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${id}-priority`} label="Priority">
        <Select id={`${id}-priority`} name="priority" defaultValue={wish.priority}>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${id}-clinician`} label="With">
        <PersonSelect id={`${id}-clinician`} name="clinicianId" people={clinicians} value={wish.clinicianId} none="Any doctor" />
      </Field>
      <Field id={`${id}-format`} label="How">
        <Select id={`${id}-format`} name="format" defaultValue={wish.format ?? ""}>
          <option value="">{hasBooking ? "As booked now" : "No preference"}</option>
          {FORMATS.map((f) => (
            <option key={f} value={f}>
              {FORMAT_LABEL[f]}
            </option>
          ))}
        </Select>
      </Field>
      {askLength ? (
        <Field id={`${id}-length`} label="Length in minutes" hint="Leave empty if not known.">
          <Input id={`${id}-length`} name="durationMin" type="number" min={5} max={480} step={5} defaultValue={wish.durationMin ?? ""} />
        </Field>
      ) : null}
    </div>
  );
}

/** Adds a patient who wants a different time, or the first time that comes up. */
export function AddToWaitingList({
  patientId,
  appointments,
  clinicians,
  clinicianId = null,
}: {
  patientId: string;
  /** Their bookings still to come. The first is chosen. */
  appointments: { id: string; label: string }[];
  clinicians: Person[];
  clinicianId?: string | null;
}) {
  const id = useId();
  const hasBooking = appointments.length > 0;
  return (
    <FormDialog label="Add to the waiting list" title="Add to the waiting list" description="Nothing is sent to the patient." submitLabel="Add" action={addToWaitingList}>
      <input type="hidden" name="patientId" value={patientId} />
      {hasBooking ? (
        <Field id={`${id}-appointment`} label="Instead of">
          <Select id={`${id}-appointment`} name="appointmentId" defaultValue={appointments[0]!.id}>
            {appointments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
            <option value="">Not instead of a booking</option>
          </Select>
        </Field>
      ) : null}
      <WishFields id={id} wish={{ wants: hasBooking ? "earlier" : "any", priority: "medium", clinicianId, format: null, durationMin: null }} clinicians={clinicians} hasBooking={hasBooking} askLength={!hasBooking} />
      <CommentField id={`${id}-comment`} value={null} />
    </FormDialog>
  );
}

/** Everything staff record about one entry. */
export function WaitingEntryForm({ entry, clinicians }: { entry: WaitingEntry; clinicians: Person[] }) {
  const id = useId();
  const offered = entry.offeredStartsAt ? londonParts(entry.offeredStartsAt) : null;
  return (
    <FormDialog label="Update" ariaLabel={`Update the waiting list entry for ${entry.name}`} title={entry.name} description="Nothing is sent to the patient." submitLabel="Save" action={updateWaitingEntry}>
      <input type="hidden" name="id" value={entry.id} />
      <WishFields id={id} wish={entry} clinicians={clinicians} hasBooking={entry.appointmentId !== null} askLength={entry.appointmentId === null} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-contacted`} label="Contacted on">
          <Input id={`${id}-contacted`} name="contactedOn" type="date" defaultValue={entry.contactedOn ?? ""} />
        </Field>
        <Field id={`${id}-response`} label="Answer">
          <Select id={`${id}-response`} name="response" defaultValue={entry.response ?? ""}>
            <option value="">Waiting for an answer</option>
            {RESPONSES.map((r) => (
              <option key={r} value={r}>
                {RESPONSE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-day`} label="Date offered">
          <Input id={`${id}-day`} name="offeredDay" type="date" defaultValue={offered?.day ?? ""} />
        </Field>
        <Field id={`${id}-time`} label="Time offered">
          <Input id={`${id}-time`} name="offeredTime" type="time" defaultValue={offered?.time ?? ""} />
        </Field>
        <Field id={`${id}-offered-with`} label="Offered with">
          <PersonSelect id={`${id}-offered-with`} name="offeredClinicianId" people={clinicians} value={entry.offeredClinicianId} none="Not said" />
        </Field>
      </div>
      <CommentField id={`${id}-comment`} value={entry.comment} />
    </FormDialog>
  );
}

/** Records that a free time was offered. Staff contact the patient themselves. */
export function OfferButton({ id, staffId, startsAt, label, ariaLabel }: { id: string; staffId: string; startsAt: string; label: string; ariaLabel: string }) {
  const [state, action, pending] = useActionState(recordOffer, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="staffId" value={staffId} />
      <input type="hidden" name="startsAt" value={startsAt} />
      <div>
        <ConfirmButton
          variant="outline"
          size="sm"
          loading={pending}
          aria-label={ariaLabel}
          confirmTitle="Record this time as offered?"
          confirmText="It is recorded as offered today. Nothing is sent to the patient and the time is not held, so please contact them yourself."
          confirmLabel="Record"
        >
          {label}
        </ConfirmButton>
      </div>
      {state.error ? <FormMessage state={state} /> : null}
    </form>
  );
}

export function RemoveFromWaitingList({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(removeFromWaitingList, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <div>
        <ConfirmButton variant="ghost" size="sm" loading={pending} aria-label={`Take off: ${name}, from the waiting list`} confirmTitle={`Take ${name} off the list?`} confirmText="The entry is closed and kept. Their appointment does not change." confirmLabel="Take off">
          Take off
        </ConfirmButton>
      </div>
      {state.error ? <FormMessage state={state} /> : null}
    </form>
  );
}

/** The reason, contact and comment for a moved or cancelled appointment. */
export function AppointmentChangeForm({ change }: { change: AppointmentChange }) {
  const id = useId();
  return (
    <FormDialog label="Update" ariaLabel={`Update the ${change.kind} appointment of ${change.name}`} title={change.name} description="Nothing is sent to the patient." submitLabel="Save" action={updateAppointmentChange}>
      <input type="hidden" name="id" value={change.id} />
      <Field id={`${id}-reason`} label="Reason" hint="Administrative only, such as away that week.">
        <Input id={`${id}-reason`} name="reason" defaultValue={change.reason ?? ""} maxLength={REASON_MAX} />
      </Field>
      <Field id={`${id}-contacted`} label="Contacted on">
        <Input id={`${id}-contacted`} name="contactedOn" type="date" defaultValue={change.contactedOn ?? ""} />
      </Field>
      <CommentField id={`${id}-comment`} value={change.comment} />
      <label className="type-body flex items-center gap-2">
        <input type="checkbox" name="finished" defaultChecked={change.archived} className="size-4 accent-secondary" />
        Nothing more to do
      </label>
    </FormDialog>
  );
}

/** The two reminders, the answer and who looks after it. */
export function FollowUpReminderForm({ row, team }: { row: FollowUpReminder; team: Person[] }) {
  const id = useId();
  return (
    <FormDialog label="Update" ariaLabel={`Update the follow-up of ${row.name}`} title={row.name} description="Nothing is sent to the patient." submitLabel="Save" action={saveFollowUpReminder}>
      <input type="hidden" name="appointmentId" value={row.appointmentId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-first`} label="First reminder">
          <Input id={`${id}-first`} name="firstOn" type="date" defaultValue={row.firstOn ?? ""} />
        </Field>
        <Field id={`${id}-second`} label="Second reminder">
          <Input id={`${id}-second`} name="secondOn" type="date" defaultValue={row.secondOn ?? ""} />
        </Field>
        <Field id={`${id}-outcome`} label="Answer" hint="Not interested takes them off the list to chase.">
          <Select id={`${id}-outcome`} name="outcome" defaultValue={row.outcome ?? ""}>
            <option value="">None yet</option>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {OUTCOME_LABEL[o]}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-owner`} label="Looked after by">
          <PersonSelect id={`${id}-owner`} name="ownerId" people={team} value={row.ownerId} none="Nobody yet" />
        </Field>
      </div>
      <CommentField id={`${id}-comment`} value={row.comment} />
    </FormDialog>
  );
}
