import { CancelCheckIn, ScheduleCheckIn } from "@/components/record/check-in-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CheckIn } from "@/lib/data/check-ins";
import { formatDate } from "@/lib/format";

const STATUS: Record<CheckIn["status"], string> = {
  scheduled: "Scheduled",
  sent: "Sent",
  not_sent: "Not sent: contact them another way",
  unconfirmed: "Not confirmed: check the Patient inbox",
  cancelled: "Cancelled",
};

/** Messages written at a consultation and sent to the patient weeks later (Dr Schoeman, 30 December 2026). */
export function CheckInsSection({ patientId, checkIns, canWrite }: { patientId: string; checkIns: CheckIn[] | null; canWrite: boolean }) {
  if (!canWrite && checkIns?.length === 0) return null;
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
        ) : checkIns.length === 0 ? (
          <p className="type-small text-content-muted">None yet. Write a message now and it is sent in a few weeks, to ask how the patient is getting on.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border">
            {checkIns.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{formatDate(c.sendOn)}</span>
                    <Badge variant={c.status === "scheduled" ? "outline" : "neutral"}>{STATUS[c.status]}</Badge>
                  </div>
                  <p className="type-body whitespace-pre-wrap">{c.body}</p>
                  {c.author ? <span className="type-small text-content-muted">{c.author}</span> : null}
                </div>
                {canWrite && c.status === "scheduled" ? <CancelCheckIn checkInId={c.id} day={formatDate(c.sendOn)} /> : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
