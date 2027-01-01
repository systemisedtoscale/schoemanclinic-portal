import { CircleCheck, CircleHelp, CircleMinus, CircleX, Clock } from "lucide-react";

import { CancelCheckIn, ScheduleCheckIn } from "@/components/record/check-in-forms";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import type { CheckIn } from "@/lib/data/check-ins";
import { formatDate } from "@/lib/format";

const STATUS = {
  scheduled: { label: "Scheduled", tone: "info", icon: Clock, todo: null },
  sent: { label: "Sent", tone: "success", icon: CircleCheck, todo: null },
  not_sent: { label: "Not sent", tone: "danger", icon: CircleX, todo: "The email did not go. Contact them another way." },
  unconfirmed: { label: "Not confirmed", tone: "warning", icon: CircleHelp, todo: "It may or may not have gone. Check the Patient inbox." },
  cancelled: { label: "Cancelled", tone: "neutral", icon: CircleMinus, todo: null },
} as const;

function Row({ checkIn: c, canWrite }: { checkIn: CheckIn; canWrite: boolean }) {
  const status = STATUS[c.status];
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span>{formatDate(c.sendOn)}</span>
          <StatusPill tone={status.tone} icon={status.icon} label={status.label} />
          {status.todo ? <span className="type-small">{status.todo}</span> : null}
        </div>
        <p className="type-body whitespace-pre-wrap">{c.body}</p>
        {c.author ? <span className="type-small text-content-muted">{c.author}</span> : null}
      </div>
      {canWrite && c.status === "scheduled" ? <CancelCheckIn checkInId={c.id} day={formatDate(c.sendOn)} /> : null}
    </li>
  );
}

/** Messages written at a consultation and sent to the patient weeks later (Dr Schoeman, 30 December 2026). */
export function CheckInsSection({ patientId, checkIns, canWrite }: { patientId: string; checkIns: CheckIn[] | null; canWrite: boolean }) {
  if (!canWrite && checkIns?.length === 0) return null;
  // What is coming, and what needs someone to act, stays in view; the rest folds away.
  const open = checkIns?.filter((c) => c.status !== "sent" && c.status !== "cancelled") ?? [];
  const past = checkIns?.filter((c) => c.status === "sent" || c.status === "cancelled") ?? [];
  return (
    <Card id="check-ins" className="scroll-mt-6">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>Check-ins</CardTitle>
          {canWrite ? <ScheduleCheckIn patientId={patientId} /> : null}
        </div>
      </CardHeader>
      <CardContent>
        {checkIns === null ? (
          <p className="type-small text-content-muted">The check-ins could not be loaded. Refresh the page to try again.</p>
        ) : open.length === 0 ? (
          <p className="type-small text-content-muted">None scheduled. Write a message now and it is sent in a few weeks, to ask how the patient is getting on.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border">
            {open.map((c) => (
              <Row key={c.id} checkIn={c} canWrite={canWrite} />
            ))}
          </ul>
        )}
        {past.length ? (
          <details className="mt-4 border-t border-surface-border pt-3">
            <summary className="type-body cursor-pointer">Earlier check-ins ({past.length})</summary>
            <ul className="flex flex-col divide-y divide-surface-border">
              {past.map((c) => (
                <Row key={c.id} checkIn={c} canWrite={canWrite} />
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}
