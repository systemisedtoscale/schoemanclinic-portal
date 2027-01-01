import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { TagLapsedButton } from "@/components/pipeline/tag-lapsed-button";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/session";
import { todayInLondon } from "@/lib/calendar/time";
import { getAdminPipeline, getAwaitingReply, getNewEnquiries, getUpcomingBirthdays, getVisitChecks, STAGES, type AwaitingReply, type NewEnquiry, type PipelinePatient } from "@/lib/data/pipeline";
import { formatDate, formatDayDate, formatTime } from "@/lib/format";
import { REACTIVATION_TAG } from "@/lib/pipeline/constants";
import { pendingClient } from "@/lib/supabase/pending";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Admin pipeline · The Schoeman Clinic" };

const CHANNEL: Record<string, string> = { call: "Call", whatsapp: "WhatsApp", sms: "Text", email: "Email" };

/** One patient on the board: who, and the one fact that put them in this column. */
function PatientCard({ p, today }: { p: PipelinePatient; today: string }) {
  let detail = "";
  let urgent = false;
  if (p.stage === "booked" || p.stage === "bloods_pending") {
    detail = p.nextAppointmentAt ? `${formatDayDate(p.nextAppointmentAt)}, ${formatTime(p.nextAppointmentAt)}${p.nextAppointmentType ? ` · ${p.nextAppointmentType}` : ""}` : "";
  } else if (p.stage === "seen") {
    detail = p.lastSeenAt ? `Seen ${formatDate(p.lastSeenAt)}${p.followUpIn ? ` · follow up in ${p.followUpIn}` : " · no follow-up set"}` : "";
  } else if (p.stage === "follow_up_due") {
    urgent = Boolean(p.followUpDueOn && p.followUpDueOn < today);
    detail = p.followUpDueOn ? `${urgent ? "Overdue since" : "Due"} ${formatDate(p.followUpDueOn)} · not booked` : "";
  } else if (p.stage === "not_booked") {
    detail = "Registered, never booked";
  }
  return (
    <li className="flex flex-col gap-1 border border-surface-border bg-surface-raised p-3">
      <Link href={`/clinic/patients/${p.patientId}`} className="type-body font-semibold text-content underline-offset-4 hover:underline">
        {p.name}
      </Link>
      {detail ? <span className={cn("type-small tabular-nums", urgent ? "text-status-danger" : "text-content-muted")}>{detail}</span> : null}
    </li>
  );
}

function EnquiryCard({ e }: { e: AwaitingReply }) {
  return (
    <li className="flex flex-col gap-1 border border-surface-border bg-surface-raised p-3">
      <Link href={e.href} className="type-body font-semibold text-content underline-offset-4 hover:underline">
        {e.name}
      </Link>
      <span className={cn("type-small tabular-nums", e.overdue ? "text-status-danger" : "text-content-muted")}>
        {CHANNEL[e.channel] ?? "Message"} {formatDate(e.lastAt)}, {formatTime(e.lastAt)} · {e.overdue ? "not called back" : "waiting for a reply"}
      </span>
    </li>
  );
}

function NewEnquiryCard({ e }: { e: NewEnquiry }) {
  return (
    <li className="flex flex-col gap-1 border border-surface-border bg-surface-raised p-3">
      {e.href ? (
        <Link href={e.href} className="type-body font-semibold text-content underline-offset-4 hover:underline">
          {e.name}
        </Link>
      ) : (
        <span className="type-body font-semibold text-content">{e.name}</span>
      )}
      <span className="type-small tabular-nums text-content-muted">
        New {formatDate(e.addedAt)}
        {e.source ? ` · ${e.source}` : ""}
      </span>
    </li>
  );
}

/**
 * The office's pipeline, in place of the admin spreadsheet (Dr Schoeman, 16 December 2026). Every column fills
 * itself from appointments, bloods, signed notes and the GoHighLevel conversations, so nobody moves cards.
 * PAs and admins.
 */
export default async function AdminPipelinePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.roles.some((r) => r === "admin" || r === "pa")) redirect("/clinic");
  // Every view is logged first, as the admin overview's are.
  const logged = await (await pendingClient()).rpc("log_admin_pipeline", { _action: "viewed" });
  if (logged.error) throw new Error("Could not write to the activity log.");

  const [patients, awaiting, birthdays, newContacts, visits] = await Promise.all([getAdminPipeline(), getAwaitingReply(), getUpcomingBirthdays(), getNewEnquiries(), getVisitChecks()]);
  const today = todayInLondon();
  const enquiries = awaiting.filter((a) => !a.isPatient);
  // New GoHighLevel contacts not already shown as waiting for a reply.
  const waiting = new Set(enquiries.map((e) => e.key.slice(2)));
  const newEnquiries = newContacts.filter((n) => !waiting.has(n.contactId));
  const notCalledBack = awaiting.filter((a) => a.overdue);
  const lapsed = patients.filter((p) => p.stage === "lapsed");
  const inStage = (key: string) => patients.filter((p) => p.stage === key);
  const notReady = (visits ?? []).filter((v) => v.missing.length > 0);
  const overdueFollowUps = inStage("follow_up_due").filter((p) => p.followUpDueOn && p.followUpDueOn < today).length;

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Admin "
        accent="pipeline"
        description="Every patient from enquiry to follow-up. Each column fills itself from appointments, blood tests, signed notes and messages, so there is nothing to move by hand."
      >
        <Button asChild size="sm" variant="outline">
          <Link href="/clinic/admin-lists">Follow-ups and waiting list</Link>
        </Button>
      </PageHeader>

      <div className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Not called back" value={String(notCalledBack.length)} context="No reply within a working day" urgent={notCalledBack.length > 0} href="#called-back" />
        <StatCard label="Bloods pending" value={String(inStage("bloods_pending").length)} href="#board" />
        <StatCard label="Follow-ups due" value={String(inStage("follow_up_due").length)} context={overdueFollowUps ? `${overdueFollowUps} overdue` : undefined} urgent={overdueFollowUps > 0} href="/clinic/admin-lists#follow-ups" />
        <StatCard label="Unpaid invoices" value="See overview" href="/clinic/overview#unpaid" />
      </div>

      <section aria-labelledby="before-visits" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="before-visits" title="Before each " accent="visit" />
        <p className="type-small text-content-muted">Visits in the next 14 days with something missing. Invoices made in GoHighLevel are on the overview, not here.</p>
        {visits === null ? (
          <EmptyState>The checks could not be loaded. Look at each record before its visit.</EmptyState>
        ) : notReady.length === 0 ? (
          <EmptyState>{visits.length === 0 ? "No visits in the next 14 days." : "Nothing is missing for any visit in the next 14 days."}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Visit</TableHead>
                <TableHead>Patient</TableHead>
                <TableHead>Missing</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {notReady.map((v) => (
                <TableRow key={v.appointmentId}>
                  <TableCell className="tabular-nums">
                    {formatDayDate(v.startsAt)}, {formatTime(v.startsAt)}
                    {v.type ? <div className="type-small text-content-muted">{v.type}</div> : null}
                  </TableCell>
                  <TableCell>
                    <Link href={`/clinic/patients/${v.patientId}`} className="text-content underline-offset-4 hover:underline">
                      {v.name}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <ul className="flex flex-col gap-0.5">
                      {v.missing.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="board" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="board" title="The " accent="board" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {STAGES.map((s) => {
            const rows = inStage(s.key);
            const count = rows.length + (s.key === "not_booked" ? enquiries.length + newEnquiries.length : 0);
            return (
              <section key={s.key} aria-labelledby={`stage-${s.key}`} className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-col gap-1 border-b border-surface-border pb-2">
                  <h3 id={`stage-${s.key}`} className="type-card-title">
                    {s.title} <span className="type-small text-content-muted">({count})</span>
                  </h3>
                  <p className="type-small text-content-muted">{s.hint}</p>
                </div>
                {count === 0 ? (
                  <p className="type-small text-content-muted">Nobody here.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {s.key === "not_booked" ? enquiries.map((e) => <EnquiryCard key={e.key} e={e} />) : null}
                    {s.key === "not_booked" ? newEnquiries.map((e) => <NewEnquiryCard key={e.key} e={e} />) : null}
                    {rows.map((p) => (
                      <PatientCard key={p.patientId} p={p} today={today} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="called-back" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="called-back" title="Waiting for a " accent="reply" />
        <p className="type-small text-content-muted">Enquiries and patients whose last call or message came in during the last 30 days and has had no reply. Red means a working day has passed.</p>
        {awaiting.length === 0 ? (
          <EmptyState>Everyone has had a reply.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Who</TableHead>
                <TableHead>Last contact</TableHead>
                <TableHead>By</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {awaiting.map((a) => (
                <TableRow key={a.key}>
                  <TableCell>
                    <Link href={a.href}>{a.name}</Link> <span className="type-small text-content-muted">{a.isPatient ? "Patient" : "Enquiry"}</span>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatDate(a.lastAt)}, {formatTime(a.lastAt)}
                  </TableCell>
                  <TableCell>{CHANNEL[a.channel] ?? "Message"}</TableCell>
                  <TableCell className={a.overdue ? "text-status-danger" : undefined}>{a.overdue ? "Not called back" : "Waiting"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="lapsed" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="lapsed" title="Not seen for " accent="six months" />
        <p className="type-small text-content-muted">
          Patients with nothing booked whose last appointment was more than six months ago. The button tags them &ldquo;{REACTIVATION_TAG}&rdquo; in GoHighLevel, whose workflow sends the
          invitation to book. Patients without a GoHighLevel contact, or who chose on registration not to hear from the clinic, are not tagged.
        </p>
        <TagLapsedButton count={lapsed.length} />
        {lapsed.length === 0 ? (
          <EmptyState>Nobody has gone six months without a visit.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead>In GoHighLevel</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lapsed.map((p) => (
                <TableRow key={p.patientId}>
                  <TableCell>
                    <Link href={`/clinic/patients/${p.patientId}`}>{p.name}</Link>
                  </TableCell>
                  <TableCell className="tabular-nums">{p.lastSeenAt ? formatDate(p.lastSeenAt) : "Never"}</TableCell>
                  <TableCell>{p.hasContact ? "Yes" : "No contact"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="birthdays" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="birthdays" title="Birthdays this " accent="week" />
        {birthdays.length === 0 ? (
          <EmptyState>No birthdays in the next seven days.</EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {birthdays.map((b) => (
              <li key={b.patientId} className="type-body">
                <Link href={`/clinic/patients/${b.patientId}`}>{b.name}</Link>{" "}
                <span className="type-small text-content-muted tabular-nums">
                  {b.on === today ? "today" : formatDayDate(b.on)}, {b.age}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
