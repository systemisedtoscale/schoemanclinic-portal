import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FORMAT_LABEL, SUBTYPE_LABEL } from "@/lib/booking/formats";
import { londonParts } from "@/lib/calendar/time";
import type { AppointmentRow } from "@/lib/data/appointments";
import { formatDayDate } from "@/lib/format";

const STATUS: Record<string, string> = { booked: "Booked", confirmed: "Confirmed", cancelled: "Cancelled", completed: "Completed", no_show: "Missed" };

export function AppointmentsTable({ rows, action, showMissingLinks = false }: { rows: AppointmentRow[]; /** For the team: say where a video appointment has no link. */ showMissingLinks?: boolean; action?: (row: AppointmentRow) => React.ReactNode }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Appointment</TableHead>
          <TableHead>With</TableHead>
          <TableHead>Where</TableHead>
          <TableHead>Status</TableHead>
          {action ? (
            <TableHead>
              <span className="sr-only">Action</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell className="tabular-nums">
              {formatDayDate(row.startsAt)}, {londonParts(row.startsAt).time}
            </TableCell>
            <TableCell>
              {row.type} <span className="type-small text-content-muted">({row.durationMin} min)</span>
              {row.subtype ? <span className="type-small block text-content-muted">{SUBTYPE_LABEL[row.subtype]}</span> : null}
            </TableCell>
            <TableCell>{row.clinicianName ?? "-"}</TableCell>
            <TableCell className="text-content-muted">
              {row.format === "phone" ? FORMAT_LABEL.phone : (row.locationName ?? (row.format ? FORMAT_LABEL[row.format] : "-"))}
              {row.videoLink && (row.status === "booked" || row.status === "confirmed") ? (
                <>
                  {" · "}
                  <a href={row.videoLink} target="_blank" rel="noopener noreferrer">
                    Join the video call<span className="sr-only"> on {formatDayDate(row.startsAt)}, Google Meet, opens in a new tab</span>
                  </a>
                </>
              ) : null}
              {showMissingLinks && row.missingLink ? <span className="type-small block text-status-warning">No video link yet</span> : null}
            </TableCell>
            <TableCell>{STATUS[row.status] ?? row.status}</TableCell>
            {action ? <TableCell>{action(row)}</TableCell> : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
