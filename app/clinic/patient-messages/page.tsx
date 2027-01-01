import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MessageSquare } from "lucide-react";

import { CHANNEL_ICONS } from "@/components/patient-messages/channel-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { getContactInbox, getPatientInbox } from "@/lib/data/patient-messages";
import { latestReplyTimes, listQuestions } from "@/lib/data/questions";
import { QuestionStatusPill } from "@/components/questions/question-parts";
import type { QuestionStatus } from "@/lib/questions/constants";
import { isGhlConfigured } from "@/lib/env";
import { importProgress } from "@/lib/patient-messages/sync";
import { formatDate, formatTime, londonDate } from "@/lib/format";
import { CHANNEL_LABELS } from "@/lib/patient-messages/channels";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Patient inbox · The Schoeman Clinic" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread and waiting" },
  // One person can take WhatsApp and another email (Zoe, 11 December 2026). By each conversation's latest message.
  { key: "whatsapp", label: "WhatsApp" },
  { key: "email", label: "Email" },
  { key: "messages", label: "Patient messages" },
  { key: "questions", label: "Portal questions" },
  { key: "contacts", label: "Other contacts" },
  { key: "junk", label: "Junk" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

/**
 * One inbox for everything patients send: GoHighLevel conversations on every channel, and questions
 * from the portal's "Ask the clinic" (Dr Schoeman, 9 December 2026). PAs and admins also see everyone
 * in GoHighLevel who is not linked to a patient, such as leads. Filters narrow it by kind.
 */
export default async function PatientMessagesPage({ searchParams }: { searchParams: Promise<{ show?: string; closed?: string }> }) {
  const { show: rawShow, closed } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const seesContacts = user.roles.some((r) => r === "pa" || r === "admin");
  const show: Filter = FILTERS.some((f) => f.key === rawShow) && (rawShow !== "contacts" || seesContacts) ? (rawShow as Filter) : "all";
  const junk = show === "junk";
  const withClosed = show === "questions" && closed === "1";
  const [patients, contacts, questions] = await Promise.all([
    getPatientInbox({ junk }),
    seesContacts ? getContactInbox({ junk }) : Promise.resolve([]),
    // A portal question is from a registered patient, so it is closed, never junk.
    junk ? Promise.resolve([]) : listQuestions({ open: !withClosed }),
  ]);
  const replied = await latestReplyTimes(questions.map((q) => q.id));
  const all = [
    ...patients.map((r) => ({ key: r.patientId, kind: "message" as const, href: `/clinic/patient-messages/${r.patientId}`, name: r.patientName, detail: r.clinicRef, lastAt: r.lastAt, channel: r.lastChannel, outbound: r.lastDirection === "outbound", preview: r.preview, unread: r.unread, handledBy: r.handledBy, questionStatus: null as QuestionStatus | null })),
    ...contacts.map((r) => ({ key: r.contactId, kind: "contact" as const, href: `/clinic/patient-messages/contact/${r.contactId}`, name: r.label, detail: null, lastAt: r.lastAt, channel: r.lastChannel, outbound: r.lastDirection === "outbound", preview: r.preview, unread: r.unread, handledBy: r.handledBy, questionStatus: null as QuestionStatus | null })),
    ...questions.map((q) => ({
      key: q.id,
      kind: "question" as const,
      href: `/clinic/questions/${q.id}`,
      name: q.patientName,
      detail: q.clinicRef,
      lastAt: replied.get(q.id) ?? q.createdAt,
      channel: null,
      outbound: false,
      preview: q.urgency === "important" ? `Important: ${q.subject}` : q.subject,
      unread: q.status === "awaiting_reply" ? 1 : 0,
      handledBy: null,
      questionStatus: q.status as QuestionStatus | null,
    })),
  ].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  const unreadCount = all.filter((r) => r.unread > 0).length;
  const inbox = all.filter((r) =>
    show === "unread"
      ? r.unread > 0
      : show === "whatsapp"
        ? r.kind !== "question" && r.channel === "whatsapp"
        : show === "email"
          ? r.kind !== "question" && r.channel === "email"
          : show === "messages"
            ? r.kind === "message"
            : show === "questions" ? r.kind === "question" : show === "contacts" ? r.kind === "contact" : true,
  );
  const progress = user.isAdmin ? await importProgress() : null;
  const today = londonDate();

  return (
    <>
      <PageHeader
        eyebrow="Inbox"
        title="Patient "
        accent="inbox"
        description="Everything patients send, in one place: WhatsApp, email and other GoHighLevel channels, kept in step both ways, and questions from the portal. Anyone on the team can answer. Reply here by email, WhatsApp or in the question; other channels are answered in GoHighLevel. Facebook and Instagram messages are shown only to a doctor who is also an admin."
      />
      {!isGhlConfigured() ? <p className="type-small mb-4 text-content-muted">GoHighLevel is not connected yet, so nothing is fetched or sent.</p> : null}
      {user.isAdmin && progress && !progress.finished ? (
        <p className="type-small mb-4 text-content-muted">
          Older GoHighLevel conversations are being brought across in the background
          {progress.reachedMs ? `, back to ${formatDate(new Date(progress.reachedMs).toISOString())} so far` : ""}. This note goes once they are all here.
        </p>
      ) : null}
      <nav aria-label="Show" className="mb-4 flex flex-wrap gap-1">
        {FILTERS.filter((f) => f.key !== "contacts" || seesContacts).map((f) => (
          <Button key={f.key} asChild size="sm" variant={show === f.key ? "primary" : "outline"}>
            <Link href={f.key === "all" ? "/clinic/patient-messages" : `/clinic/patient-messages?show=${f.key}`} aria-current={show === f.key ? "page" : undefined}>
              {f.label}
              {f.key === "unread" && !junk && unreadCount > 0 ? ` (${unreadCount})` : ""}
            </Link>
          </Button>
        ))}
      </nav>
      {show === "questions" ? (
        <p className="type-small mb-4">
          <Link href={withClosed ? "/clinic/patient-messages?show=questions" : "/clinic/patient-messages?show=questions&closed=1"}>
            {withClosed ? "Open questions only" : "Include closed questions"}
          </Link>
        </p>
      ) : null}
      {junk ? (
        <p className="type-small mb-4 text-content-muted">
          Conversations taken out of the inbox. If a patient writes or calls again, their conversation returns to the inbox by itself. Messages from anyone else stay here, and are not counted as unread in the sidebar. Nothing is deleted. To bring one back, open it and choose Move back to the inbox{seesContacts ? "" : " (PAs and admins)"}.
        </p>
      ) : null}
      {inbox.length === 0 ? (
        <EmptyState>{junk ? "Nothing in Junk." : show === "unread" ? "Nothing unread or waiting. You are up to date." : "Nothing here yet. Messages and questions appear as patients send them."}</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-surface-border overflow-hidden rounded-card border border-surface-border bg-surface-raised">
          {inbox.map((row) => {
            const Icon = row.channel ? CHANNEL_ICONS[row.channel] : MessageSquare;
            return (
              <li key={row.key}>
                <Link
                  href={row.href}
                  prefetch={false}
                  className="flex items-center gap-4 px-5 py-4 text-content no-underline transition-colors duration-150 ease-out hover:bg-surface-sunken"
                >
                  <Icon aria-hidden className="size-5 shrink-0 text-content-muted" />
                  <span className="sr-only">{row.channel ? `${CHANNEL_LABELS[row.channel]}: ` : ""}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className={cn("type-value", row.unread > 0 && "font-semibold")}>{row.name}</span>
                      {row.detail ? <span className="type-small text-content-muted">{row.detail}</span> : null}
                      {row.kind === "contact" ? <Badge variant="outline">Contact</Badge> : null}
                      {row.handledBy ? <Badge variant="neutral">Handled by {row.handledBy}</Badge> : null}
                      {row.kind === "question" ? <Badge variant="outline">Portal question</Badge> : null}
                    </div>
                    <p className="type-small truncate text-content-muted">
                      {row.outbound ? "Clinic: " : ""}
                      {row.preview || "(no text)"}
                    </p>
                  </div>
                  <time dateTime={row.lastAt} className="type-small shrink-0 text-content-muted">
                    {londonDate(new Date(row.lastAt)) === today ? formatTime(row.lastAt) : formatDate(row.lastAt)}
                  </time>
                  {row.kind === "question" ? (
                    row.questionStatus ? <QuestionStatusPill status={row.questionStatus} /> : null
                  ) : row.unread > 0 ? (
                    <Badge>
                      {row.unread}
                      <span className="sr-only"> unread</span>
                    </Badge>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
