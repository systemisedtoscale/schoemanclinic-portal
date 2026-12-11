"use client";

import { useActionState } from "react";
import { RefreshCw } from "lucide-react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { checkTdlNow, mapLabCode, matchFeedMessage, rejectFeedMessage, type FeedFormState } from "@/lib/labs/feed-actions";

const initial: FeedFormState = {};

/** A PA or doctor files a waiting TDL message under a patient. */
export function MatchFeedForm({ messageId, patients }: { messageId: string; patients: { id: string; name: string; clinicRef: string }[] }) {
  const [state, action, pending] = useActionState(matchFeedMessage, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="messageId" value={messageId} />
      <div className="flex flex-wrap items-center gap-2">
        <Select name="patientId" aria-label="Patient" defaultValue="" required className="max-w-64">
          <option value="" disabled>
            Choose a patient
          </option>
          {patients.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.clinicRef}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" variant="outline" loading={pending}>
          Match
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Turns a waiting TDL message away, saying why. */
export function RejectFeedForm({ messageId }: { messageId: string }) {
  const [state, action, pending] = useActionState(rejectFeedMessage, initial);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="messageId" value={messageId} />
      <div className="flex flex-wrap items-center gap-2">
        <Input name="reason" aria-label="Why these results are turned away" placeholder="Why it is turned away" maxLength={500} className="max-w-64" />
        <ConfirmButton
          size="sm"
          variant="outline"
          loading={pending}
          confirmVariant="destructive"
          confirmTitle="Turn these results away?"
          confirmText="They leave the queue, and the name and date of birth the lab sent are cleared. The record of the message is kept."
          confirmLabel="Turn away"
        >
          Turn away
        </ConfirmButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Maps one of TDL's codes to a clinic marker, for reports from now on. */
export function MapCodeForm({ code, name, reportId, markers }: { code: string; name: string; reportId: string; markers: { id: string; name: string; unit: string | null }[] }) {
  const [state, action, pending] = useActionState(mapLabCode, initial);
  return (
    <form action={action} className="flex flex-col gap-1.5">
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="reportId" value={reportId} />
      <div className="flex flex-wrap items-center gap-2">
        <span className="type-small min-w-48">
          {name} <span className="text-content-muted">({code})</span>
        </span>
        <Select name="markerId" aria-label={`Marker for ${name}`} defaultValue="" required className="max-w-64">
          <option value="" disabled>
            Choose a marker
          </option>
          {markers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.unit ? ` (${m.unit})` : ""}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" variant="outline" loading={pending}>
          Map
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Reads TDL's waiting files now. */
export function CheckTdlButton() {
  const [state, action, pending] = useActionState(checkTdlNow, initial);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <Button type="submit" variant="outline" size="sm" loading={pending}>
        <RefreshCw aria-hidden />
        Check TDL now
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
