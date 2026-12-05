import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CalendarDays, FileText, FlaskConical, Mail, Pill, Stethoscope, type LucideIcon } from "lucide-react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { getPatientRecord } from "@/lib/data/patient-record";
import { getRecordTimeline, TIMELINE_KINDS, type TimelineKind } from "@/lib/data/record-timeline";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Timeline · The Schoeman Clinic" };

const KIND: Record<TimelineKind, { label: string; icon: LucideIcon }> = {
  results: { label: "Results", icon: FlaskConical },
  medicines: { label: "Medicines", icon: Pill },
  diagnoses: { label: "Diagnoses", icon: Stethoscope },
  notes: { label: "Notes", icon: FileText },
  letters: { label: "Letters", icon: Mail },
  appointments: { label: "Appointments", icon: CalendarDays },
};

/** The whole record on one dated line, so what happened before and after a change is plain to see. */
export default async function PatientTimelinePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ only?: string }> }) {
  const { id } = await params;
  const { only } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const record = await getPatientRecord(id);
  if (!record) notFound();
  const logged = await (await createClient()).rpc("log_record_view", { _patient: record.id, _entity: "patient_profiles" });
  if (logged.error) throw new Error("Could not write to the activity log.");

  const filter = TIMELINE_KINDS.find((k) => k === only) ?? null;
  const all = await getRecordTimeline(record.id);
  const events = filter ? all.filter((e) => e.kind === filter) : all;
  const byYear = new Map<string, typeof events>();
  for (const e of events) byYear.set(e.date.slice(0, 4), [...(byYear.get(e.date.slice(0, 4)) ?? []), e]);
  const base = `/clinic/patients/${record.id}/timeline`;

  return (
    <>
      <Link href={`/clinic/patients/${record.id}`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Back to {record.name}
      </Link>
      <PageHeader
        eyebrow={record.clinicRef}
        title={`${record.name}, `}
        accent="year by year"
        description="Results, medicines started, diagnoses, signed notes and letters, and appointments on one line, newest first. Results with a value out of range are marked."
      >
        <Button asChild size="sm" variant="outline">
          <Link href={`/clinic/patients/${record.id}/trends`}>See the trends</Link>
        </Button>
      </PageHeader>

      <nav aria-label="Show only" className="mb-8 flex flex-wrap gap-2">
        <Button asChild size="sm" variant={filter ? "outline" : "primary"}>
          <Link href={base} aria-current={filter ? undefined : "page"}>
            Everything ({all.length})
          </Link>
        </Button>
        {TIMELINE_KINDS.map((k) => {
          const count = all.filter((e) => e.kind === k).length;
          if (count === 0) return null;
          return (
            <Button key={k} asChild size="sm" variant={filter === k ? "primary" : "outline"}>
              <Link href={`${base}?only=${k}`} aria-current={filter === k ? "page" : undefined}>
                {KIND[k].label} ({count})
              </Link>
            </Button>
          );
        })}
      </nav>

      {events.length === 0 ? (
        <EmptyState>Nothing on the record yet.</EmptyState>
      ) : (
        [...byYear].map(([year, rows]) => (
          <section key={year} aria-labelledby={`year-${year}`} className="mb-10">
            <h2 id={`year-${year}`} className="type-section-title mb-3">
              {year}
            </h2>
            <ol className="flex flex-col border-l border-surface-border">
              {rows.map((e, i) => {
                const look = KIND[e.kind];
                return (
                  <li key={`${e.date}-${i}`} className="relative flex gap-4 py-2 pl-6">
                    <span
                      aria-hidden
                      className={cn("absolute top-3.5 -left-1.5 size-3 rounded-round border border-surface-border", e.notable ? "bg-status-danger" : "bg-surface-raised")}
                    />
                    <span className="type-small w-24 shrink-0 text-content-muted tabular-nums">{formatDate(e.date)}</span>
                    <div className="flex min-w-0 flex-col">
                      <span className="type-eyebrow flex items-center gap-1.5 text-content-muted">
                        <look.icon className="size-3.5" aria-hidden />
                        {look.label}
                        {e.notable ? <span className="text-status-danger">· Worth a look</span> : null}
                      </span>
                      {e.href ? (
                        <Link href={e.href}>
                          {e.title}
                        </Link>
                      ) : (
                        <span className="text-content">{e.title}</span>
                      )}
                      {e.detail ? <span className="type-small text-content-muted">{e.detail}</span> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
    </>
  );
}
