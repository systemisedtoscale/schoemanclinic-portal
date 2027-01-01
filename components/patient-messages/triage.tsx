"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ConversationState } from "@/lib/data/patient-messages";
import { formatDate } from "@/lib/format";
import { setConversationHandler, setConversationJunk, type TriageState } from "@/lib/patient-messages/actions";

const initial: TriageState = {};

function Outcome({ state }: { state: TriageState }) {
  if (state.error) {
    return (
      <p role="alert" className="type-small text-status-danger">
        {state.error}
      </p>
    );
  }
  return state.saved ? (
    <p role="status" className="type-small text-content-muted">
      {state.saved}
    </p>
  ) : null;
}

/**
 * Who is handling a conversation and whether it is in Junk, above the messages. PAs and admins change
 * both; the rest of the team reads them. The database applies the same rule.
 */
function ConversationTriage({
  contactId,
  state,
  people,
  canChange,
  isPatient = false,
}: {
  contactId: string;
  state: ConversationState;
  /** The current team, to choose from. */
  people: { id: string; name: string }[];
  canChange: boolean;
  isPatient?: boolean;
}) {
  const [junkState, junkAction, moving] = useActionState(setConversationJunk, initial);
  const [handlerState, handlerAction, saving] = useActionState(setConversationHandler, initial);
  const { junkedAt, junkedBy, handledBy } = state;
  const junkLine = junkedAt ? `In Junk since ${formatDate(junkedAt)}${junkedBy ? `, moved by ${junkedBy}` : ""}.` : null;

  if (!canChange) {
    if (!junkLine && !handledBy) return null;
    return <p className="type-small text-content-muted">{[handledBy ? `Handled by ${handledBy.name}.` : null, junkLine].filter(Boolean).join(" ")}</p>;
  }
  // Someone who has since left stays shown until another person is chosen.
  const choices = handledBy && !people.some((p) => p.id === handledBy.id) ? [handledBy, ...people] : people;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <form action={handlerAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="contact" value={contactId} />
        <Label htmlFor="conversation-handler">Handled by</Label>
        <Select id="conversation-handler" name="staff" key={handledBy?.id ?? "nobody"} defaultValue={handledBy?.id ?? ""}>
          <option value="">Nobody yet</option>
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" variant="outline" loading={saving}>
          Save
        </Button>
        <Outcome state={handlerState} />
      </form>
      <form action={junkAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="contact" value={contactId} />
        <input type="hidden" name="junk" value={junkedAt ? "false" : "true"} />
        {junkedAt ? (
          <>
            <p className="type-small text-content-muted">{junkLine}</p>
            <Button type="submit" size="sm" variant="outline" loading={moving}>
              Move back to the inbox
            </Button>
          </>
        ) : (
          <ConfirmButton
            size="sm"
            variant="ghost"
            disabled={moving}
            confirmTitle="Move this conversation to Junk?"
            confirmText={`It leaves the inbox and the unread count for the whole team. ${isPatient ? "If this patient writes or calls again, it comes back to the inbox by itself." : "New messages from them go to Junk too."} Nothing is deleted. You can move it back at any time.`}
            confirmLabel="Move to Junk"
          >
            Move to Junk
          </ConfirmButton>
        )}
        <Outcome state={junkState} />
      </form>
    </div>
  );
}

export { ConversationTriage };
