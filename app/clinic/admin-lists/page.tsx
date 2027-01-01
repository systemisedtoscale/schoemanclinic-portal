import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarCheck, CalendarX, Check, Clock, Minus, TriangleAlert } from "lucide-react";

import { AppointmentChangeForm, FollowUpReminderForm, OfferButton, RemoveFromWaitingList, WaitingEntryForm, type Person } from "@/components/admin-lists/forms";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { StatusPill } from "@/components/ui/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LIST_KEEPERS, LIST_READERS, OUTCOME_LABEL, PRIORITY_LABEL, WANTS_LABEL } from "@/lib/admin-lists/constants";
import { getCurrentUser } from "@/lib/auth/session";
import { FORMAT_LABEL } from "@/lib/booking/formats";
import { londonParts, todayInLondon } from "@/lib/calendar/time";
import {
  getAppointmentChanges,
  getFollowUpReminders,
  getNewPatients,
  getOpenings,
  getTeam,
  getWaitingList,
  LOOK_AHEAD_DAYS,
  type AppointmentChange,
  type FollowUpReminder,
  type WaitingEntry,
} from "@/lib/data/admin-lists";
import { formatDate, formatDayDate, formatTime } from "@/lib/format";
import { pendingClient } from "@/lib/supabase/pending";
import { cn } from "@/lib/utils";

export const maxDuration = 60;
export const metadata: Metadata = { title: "Admin lists · The Schoeman Clinic" };

const when = (at: string) => `${formatDayDate(at)}, ${formatTime(at)}`;

function PatientLink({ id, name }: { id: string; name: string }) {
  return (
    <Link href={`/clinic/patients/${id}`} className="text-content underline decoration-surface-border underline-offset-4 hover:decoration-current">
      {name}
    </Link>
  );
}

/** A second, quieter line in a table cell. */
function Line({ children, urgent = false }: { children: React.ReactNode; urgent?: boolean }) {
  return <div className={cn("type-small tabular-nums", urgent ? "text-status-danger" : "text-content-muted")}>{children}</div>;
}

function FollowUpStatus({ row, today }: { row: FollowUpReminder; today: string }) {
  if (row.bookedFor) return <StatusPill tone="success" icon={Check} label="Booked" />;
  if (row.outcome === "not_interested") return <StatusPill tone="neutral" icon={Minus} label="Not interested" />;
  if (row.dueOn && row.dueOn < today) return <StatusPill tone="danger" icon={TriangleAlert} label="Overdue" />;
  return <StatusPill tone="warning" icon={Clock} label="Due" />;
}

function FollowUpTable({ rows, today, names, team, canKeep }: { rows: FollowUpReminder[]; today: string; names: Map<string, string>; team: Person[]; canKeep: boolean }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Patient</TableHead>
          <TableHead>Due</TableHead>
          <TableHead>Reminders</TableHead>
          <TableHead>Answer</TableHead>
          <TableHead>Status</TableHead>
          {canKeep ? <TableHead>Update</TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.appointmentId}>
            <TableCell>
              <PatientLink id={r.patientId} name={r.name} />
              <Line>
                {r.lastType}, {formatDate(r.lastSeenAt)}
                {r.clinicianId && names.has(r.clinicianId) ? ` with ${names.get(r.clinicianId)}` : ""}
              </Line>
            </TableCell>
            <TableCell className="tabular-nums">{r.dueOn ? formatDate(r.dueOn) : "No date"}</TableCell>
            <TableCell className="tabular-nums">
              {r.firstOn ? `First ${formatDate(r.firstOn)}` : "None yet"}
              {r.secondOn ? <div>Second {formatDate(r.secondOn)}</div> : null}
              {r.ownerId ? <Line>{names.get(r.ownerId) ?? "Someone who has left"}</Line> : null}
            </TableCell>
            <TableCell>
              {r.outcome ? OUTCOME_LABEL[r.outcome] : "None yet"}
              {r.comment ? <Line>{r.comment}</Line> : null}
            </TableCell>
            <TableCell>
              <FollowUpStatus row={r} today={today} />
              {r.bookedFor ? <Line>{when(r.bookedFor)}</Line> : null}
            </TableCell>
            {canKeep ? (
              <TableCell>
                <FollowUpReminderForm row={r} team={team} />
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Where the office books an accepted time: the booking itself, or a new one for the patient. */
function bookingHref(e: WaitingEntry): string {
  if (e.hasLiveBooking && e.appointmentId) return `/clinic/diary/${e.appointmentId}`;
  const query = new URLSearchParams({
    ...(e.offeredClinicianId ? { staff: e.offeredClinicianId } : {}),
    ...(e.offeredStartsAt ? { from: londonParts(e.offeredStartsAt).day } : {}),
  }).toString();
  return `/clinic/patients/${e.patientId}/book${query ? `?${query}` : ""}`;
}

function ChangesTable({ rows, names, canKeep }: { rows: AppointmentChange[]; names: Map<string, string>; canKeep: boolean }) {
  const withName = (id: string | null) => (id && names.has(id) ? ` with ${names.get(id)}` : "");
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Patient</TableHead>
          <TableHead>Appointment</TableHead>
          <TableHead>Change</TableHead>
          <TableHead>Reason and contact</TableHead>
          <TableHead>New booking</TableHead>
          {canKeep ? <TableHead>Update</TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => (
          <TableRow key={c.id}>
            <TableCell>
              <PatientLink id={c.patientId} name={c.name} />
            </TableCell>
            <TableCell className="tabular-nums">
              {when(c.fromStartsAt)}
              <Line>
                {c.type}, {c.durationMin} min{c.format ? `, ${FORMAT_LABEL[c.format].toLowerCase()}` : ""}
                {withName(c.fromClinicianId)}
              </Line>
            </TableCell>
            <TableCell>
              <StatusPill tone={c.kind === "moved" ? "info" : "warning"} icon={c.kind === "moved" ? CalendarCheck : CalendarX} label={c.kind === "moved" ? "Moved" : "Cancelled"} />
              <Line>
                {formatDate(c.changedAt)}
                {c.changedByName ? ` by ${c.changedByName}` : ""}
              </Line>
            </TableCell>
            <TableCell>
              {c.reason ?? "No reason given"}
              <Line>{c.contactedOn ? `Contacted ${formatDate(c.contactedOn)}` : "Not contacted"}</Line>
              {c.comment ? <Line>{c.comment}</Line> : null}
            </TableCell>
            <TableCell className="tabular-nums">
              {c.kind === "moved" && c.toStartsAt ? (
                <>
                  {when(c.toStartsAt)}
                  {c.toClinicianId !== c.fromClinicianId ? <Line>{`Now${withName(c.toClinicianId)}`}</Line> : null}
                </>
              ) : c.nextStartsAt ? (
                <>
                  {when(c.nextStartsAt)}
                  <Line>{c.nextType}</Line>
                </>
              ) : (
                <>
                  <span className={c.archived ? undefined : "text-status-danger"}>None</span>
                  {c.archived ? <Line>Nothing more to do</Line> : null}
                </>
              )}
            </TableCell>
            {canKeep ? (
              <TableCell>
                <AppointmentChangeForm change={c} />
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * The office's lists, in place of the admin spreadsheet (Dr Schoeman, January 2027): follow-ups to chase,
 * the waiting list, moved and cancelled appointments, and new patients. Dates and bookings are read live;
 * staff add only what Clinic Hub cannot know. PAs and admins keep them, doctors read them.
 */
export default async function AdminListsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.roles.some((r) => LIST_READERS.some((reader) => reader === r))) redirect("/clinic");
  const canKeep = user.roles.some((r) => LIST_KEEPERS.some((keeper) => keeper === r));
  // Every view is logged first, as the admin pipeline's are.
  const logged = await (await pendingClient()).rpc("log_admin_lists_view");
  if (logged.error) throw new Error("Could not write to the activity log.");

  const [followUps, waiting, changes, newPatients, team] = await Promise.all([getFollowUpReminders(), getWaitingList(), getAppointmentChanges(), getNewPatients(), getTeam()]);
  const openings = await getOpenings(waiting, changes, team);

  const today = todayInLondon();
  const names = new Map(team.map((t) => [t.staffId, t.name]));
  const people: Person[] = team.map((t) => ({ staffId: t.staffId, name: t.name }));
  const clinicians: Person[] = team.filter((t) => t.role === "doctor" || t.role === "nurse" || t.role === "health_coach").map((t) => ({ staffId: t.staffId, name: t.name }));

  const toChase = followUps.filter((f) => !f.bookedFor && f.outcome !== "not_interested");
  const finished = followUps.filter((f) => f.bookedFor || f.outcome === "not_interested");
  const overdue = toChase.filter((f) => f.dueOn && f.dueOn < today).length;
  const toRebook = changes.filter((c) => c.kind === "cancelled" && !c.nextStartsAt && !c.archived);
  const otherChanges = changes.filter((c) => !toRebook.includes(c));
  const suited = openings.freed.filter((f) => f.suits.length > 0);

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Admin "
        accent="lists"
        description="Follow-ups, the waiting list, moved and cancelled appointments, and new patients. Dates and bookings fill themselves in. Nothing on this page sends a message to a patient."
      >
        {canKeep ? (
          <Button asChild size="sm" variant="outline">
            <Link href="/clinic/diary/book">Find a patient to add</Link>
          </Button>
        ) : null}
      </PageHeader>

      <div className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Follow-ups to chase" value={String(toChase.length)} context={overdue ? `${overdue} overdue` : undefined} urgent={overdue > 0} href="#follow-ups" />
        <StatCard label="Waiting for a time" value={String(waiting.length)} context={suited.length ? `${suited.length} freed ${suited.length === 1 ? "time suits" : "times suit"} someone` : undefined} href="#waiting" />
        <StatCard label="Still to rebook" value={String(toRebook.length)} urgent={toRebook.length > 0} href="#changes" />
        <StatCard label="New patients" value={String(newPatients.length)} context="Added in the last 60 days" href="#new-patients" />
      </div>

      <section aria-labelledby="follow-ups" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="follow-ups" title="Follow-ups to " accent="chase" />
        <p className="type-small text-content-muted">
          Due within two weeks or overdue, from &ldquo;Follow up in&rdquo; on the latest signed note, with nothing booked. Once the patient books, the follow-up is done by itself.
        </p>
        {toChase.length === 0 ? <EmptyState>Nobody to chase.</EmptyState> : <FollowUpTable rows={toChase} today={today} names={names} team={people} canKeep={canKeep} />}
        {finished.length > 0 ? (
          <details className="flex flex-col gap-4">
            <summary className="type-button-label cursor-pointer py-2">Finished ({finished.length})</summary>
            <FollowUpTable rows={finished} today={today} names={names} team={people} canKeep={canKeep} />
          </details>
        ) : null}
      </section>

      <section aria-labelledby="waiting" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="waiting" title="Waiting " accent="list" />
        <p className="type-small text-content-muted">
          Patients who want a different time. Add one from their booking in the diary, or from &ldquo;Book&rdquo; on their record. An entry closes by itself when their appointment is moved the way they asked, or when they are booked.
        </p>
        {openings.unread.length > 0 ? <p className="type-small text-status-danger">Free times could not be read for {openings.unread.join(", ")}. Check the diary.</p> : null}
        {openings.googleUnread.length > 0 ? (
          <p className="type-small text-status-danger">Google Calendar could not be read for {openings.googleUnread.join(", ")}. Check their calendar before offering a time.</p>
        ) : null}

        {openings.freed.length > 0 ? (
          <div className="flex flex-col gap-3">
            <h3 className="type-card-title">Times just freed</h3>
            <ul className="flex flex-col divide-y divide-surface-border border border-surface-border bg-surface-raised">
              {openings.freed.map((f) => (
                <li key={f.key} className="flex flex-col gap-3 px-4 py-3">
                  <div>
                    <span className="type-value tabular-nums">{when(f.startsAt)}</span>
                    <Line>
                      {names.get(f.staffId)}, {f.durationMin} min. Left by an appointment that was {f.kind}.
                    </Line>
                  </div>
                  {f.suits.length === 0 ? (
                    <p className="type-small text-content-muted">It suits nobody on the list.</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {f.suits.map((e) => (
                        <li key={e.id} className="flex flex-wrap items-center justify-between gap-3">
                          <span>
                            <PatientLink id={e.patientId} name={e.name} />
                            <span className="type-small text-content-muted">
                              {" "}
                              · {PRIORITY_LABEL[e.priority]} priority · wants {WANTS_LABEL[e.wants].toLowerCase()}
                              {e.bloodsIn === false ? " · bloods not in" : ""}
                            </span>
                          </span>
                          {canKeep ? <OfferButton id={e.id} staffId={f.staffId} startsAt={f.startsAt} label="Record as offered" ariaLabel={`Record as offered: ${when(f.startsAt)}, to ${e.name}`} /> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {waiting.length === 0 ? (
          <EmptyState>Nobody is waiting for a different time.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Booked now</TableHead>
                <TableHead>Wants</TableHead>
                <TableHead>First free times</TableHead>
                <TableHead>Contact and offer</TableHead>
                {canKeep ? <TableHead>Update</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {waiting.map((e) => {
                const free = openings.free.get(e.id) ?? [];
                // No free time and a calendar that could not be read is not the same as no free time.
                const unsure = e.clinicianId ? openings.unread.includes(names.get(e.clinicianId) ?? "") : openings.unread.length > 0;
                return (
                  <TableRow key={e.id}>
                    <TableCell>
                      <PatientLink id={e.patientId} name={e.name} />
                      <Line urgent={e.priority === "high"}>{PRIORITY_LABEL[e.priority]} priority</Line>
                      <Line>Added {formatDate(e.addedAt)}</Line>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {e.hasLiveBooking && e.currentStartsAt ? when(e.currentStartsAt) : e.appointmentId ? "Cancelled or passed" : "Nothing booked"}
                      {e.currentType ? (
                        <Line>
                          {e.currentType}
                          {e.durationMin ? `, ${e.durationMin} min` : ""}
                        </Line>
                      ) : e.durationMin ? (
                        <Line>{e.durationMin} min</Line>
                      ) : null}
                      {e.bloodsIn === null ? null : <Line urgent={!e.bloodsIn}>{e.bloodsIn ? "Bloods in" : "Bloods not in"}</Line>}
                    </TableCell>
                    <TableCell>
                      {WANTS_LABEL[e.wants]}
                      <Line>{e.clinicianId ? (names.get(e.clinicianId) ?? "Someone who has left") : "Any doctor"}</Line>
                      {e.format ?? e.currentFormat ? <Line>{FORMAT_LABEL[(e.format ?? e.currentFormat)!]}</Line> : null}
                      {e.comment ? <Line>{e.comment}</Line> : null}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {free.length === 0 && unsure ? (
                        <span className="text-status-danger">Could not be read. Check the diary.</span>
                      ) : free.length === 0 ? (
                        <span className="text-content-muted">None in the next {LOOK_AHEAD_DAYS / 7} weeks</span>
                      ) : (
                        <ul className="flex flex-col gap-1">
                          {free.map((t) => (
                            <li key={`${t.staffId}-${t.startsAt}`}>
                              {when(t.startsAt)}
                              {e.clinicianId ? "" : `, ${names.get(t.staffId)}`}
                            </li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {e.contactedOn ? `Contacted ${formatDate(e.contactedOn)}` : "Not contacted"}
                      {e.offeredStartsAt ? (
                        <Line>
                          Offered {when(e.offeredStartsAt)}
                          {e.offeredClinicianId && names.has(e.offeredClinicianId) ? ` with ${names.get(e.offeredClinicianId)}` : ""}
                        </Line>
                      ) : null}
                      {e.response === "declined" ? <Line>Declined</Line> : null}
                      {e.response === "accepted" ? (
                        canKeep ? (
                          <Link href={bookingHref(e)} className="type-small">
                            Accepted. {e.hasLiveBooking ? "Move the appointment" : "Book it"}
                          </Link>
                        ) : (
                          <Line>Accepted</Line>
                        )
                      ) : null}
                    </TableCell>
                    {canKeep ? (
                      <TableCell>
                        <div className="flex flex-col items-start gap-2">
                          <WaitingEntryForm entry={e} clinicians={clinicians} />
                          <RemoveFromWaitingList id={e.id} name={e.name} />
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="changes" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="changes" title="Moved and " accent="cancelled" />
        <p className="type-small text-content-muted">Filled in each time an appointment is moved or cancelled. First, cancelled appointments whose patient has nothing else booked since.</p>
        {toRebook.length === 0 ? <EmptyState>Everyone who cancelled has booked again, or needs nothing more.</EmptyState> : <ChangesTable rows={toRebook} names={names} canKeep={canKeep} />}
        {otherChanges.length > 0 ? (
          <details className="flex flex-col gap-4">
            <summary className="type-button-label cursor-pointer py-2">Other changes in the last 60 days ({otherChanges.length})</summary>
            <ChangesTable rows={otherChanges} names={names} canKeep={canKeep} />
          </details>
        ) : null}
      </section>

      <section aria-labelledby="new-patients" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="new-patients" title="New " accent="patients" />
        <p className="type-small text-content-muted">Added in the last 60 days, read from their records. Patients moved across from Semble are left out.</p>
        {newPatients.length === 0 ? (
          <EmptyState>No new patients in the last 60 days.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Referred by</TableHead>
                <TableHead>Registration form</TableHead>
                <TableHead>First appointment</TableHead>
                <TableHead>Bloods</TableHead>
                <TableHead>First letter</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {newPatients.map((p) => (
                <TableRow key={p.patientId}>
                  <TableCell>
                    <PatientLink id={p.patientId} name={p.name} />
                    <Line>Added {formatDate(p.addedAt)}</Line>
                  </TableCell>
                  <TableCell>{p.referredBy ?? "Not known"}</TableCell>
                  <TableCell className="tabular-nums">{p.registeredAt ? `Signed ${formatDate(p.registeredAt)}` : p.hasAccount ? "Not signed yet" : "No account yet"}</TableCell>
                  <TableCell className="tabular-nums">
                    {p.firstAppointmentAt ? when(p.firstAppointmentAt) : "Not booked"}
                    {p.clinicianId && names.has(p.clinicianId) ? <Line>{names.get(p.clinicianId)}</Line> : null}
                  </TableCell>
                  <TableCell>{p.bloods}</TableCell>
                  <TableCell className="tabular-nums">{p.letterSignedAt ? `Signed ${formatDate(p.letterSignedAt)}` : "None yet"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  );
}
