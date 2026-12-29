import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { CompareChart } from "@/components/trends/compare-chart";
import { RecordReview } from "@/components/trends/record-review";
import { TrendRow } from "@/components/trends/trend-parts";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { isAssistantOn } from "@/lib/ai/claude";
import { getCurrentUser } from "@/lib/auth/session";
import { getMyStaffId, getPatientRecord } from "@/lib/data/patient-record";
import { getLatestReview } from "@/lib/data/record-review";
import { flaggedTrends, getPatientTrends } from "@/lib/data/trends";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Trends · The Schoeman Clinic" };

// Reviewing the whole record can take up to a minute.
export const maxDuration = 120;

/** Every result a patient has had, one line per marker across the years, with what needs a look first. */
export default async function PatientTrendsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string }> }) {
  const { id } = await params;
  const { show } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const record = await getPatientRecord(id);
  if (!record) notFound();
  const logged = await (await createClient()).rpc("log_record_view", { _patient: record.id, _entity: "patient_profiles" });
  if (logged.error) throw new Error("Could not write to the activity log.");

  const isDoctor = user.roles.includes("doctor");
  const myStaffId = isDoctor ? await getMyStaffId(user.id) : null;
  const [trends, review] = await Promise.all([getPatientTrends(record.id), isDoctor ? getLatestReview(record.id, myStaffId) : Promise.resolve(null)]);
  const flagged = flaggedTrends(trends);
  const showAll = show === "all" || flagged.length === 0;
  const listed = showAll ? trends : flagged;
  const href = (markerId: string) => `/clinic/patients/${record.id}/trends/${markerId}`;

  const byCategory = new Map<string, typeof listed>();
  for (const t of listed) byCategory.set(t.category || "Other", [...(byCategory.get(t.category || "Other") ?? []), t]);

  return (
    <>
      <Link href={`/clinic/patients/${record.id}`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Back to {record.name}
      </Link>
      <PageHeader
        eyebrow={record.clinicRef}
        title={`${record.name} `}
        accent="over time"
        description="Every result they have had, one line per marker, oldest to newest. Flags come from fixed rules: out of range now, a steady change over three or more results (even inside the range), out of range more than once, or close to the edge of the range."
      >
        <Button asChild size="sm" variant="outline">
          <Link href={`/clinic/patients/${record.id}/timeline`}>See the timeline</Link>
        </Button>
      </PageHeader>

      {isDoctor ? (
        <section aria-labelledby="review" className="mb-12 flex flex-col gap-4">
          <SectionHeader id="review" title="Worth a " accent="closer look" />
          <RecordReview patientId={record.id} review={review} assistantOn={isAssistantOn()} />
        </section>
      ) : null}

      {trends.length > 0 ? (
        <section id="compare" aria-labelledby="compare-title" className="mb-12 flex scroll-mt-6 flex-col gap-4">
          <SectionHeader id="compare-title" title="Compare " accent="markers" />
          <CompareChart
            series={trends
              .filter((t) => t.points.length > 0)
              .map((t) => ({ markerId: t.markerId, name: t.name, category: t.category, unit: t.unit, points: t.points.map((p) => ({ date: p.date, value: p.value })) }))}
          />
        </section>
      ) : null}

      <section aria-labelledby="markers" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="markers" title="Every " accent="marker">
          {flagged.length > 0 ? (
            <nav aria-label="Show" className="flex items-center gap-2">
              <Button asChild size="sm" variant={showAll ? "outline" : "primary"}>
                <Link href={`/clinic/patients/${record.id}/trends`} aria-current={showAll ? undefined : "page"}>
                  Needs a look ({flagged.length})
                </Link>
              </Button>
              <Button asChild size="sm" variant={showAll ? "primary" : "outline"}>
                <Link href={`/clinic/patients/${record.id}/trends?show=all`} aria-current={showAll ? "page" : undefined}>
                  All ({trends.length})
                </Link>
              </Button>
            </nav>
          ) : null}
        </SectionHeader>
        {trends.length === 0 ? (
          <EmptyState>No results yet. Results from the lab feed, PDF imports and older results entered by hand all appear here.</EmptyState>
        ) : (
          <>
            {!showAll ? null : flagged.length === 0 ? <p className="type-small text-content-muted">Nothing is flagged by the rules.</p> : null}
            {[...byCategory].map(([category, rows]) => (
              <div key={category}>
                <h3 className="type-eyebrow mb-1 text-content-muted">{category}</h3>
                <ul className="flex flex-col divide-y divide-surface-border">
                  {rows.map((t) => (
                    <TrendRow key={t.markerId} trend={t} href={href(t.markerId)} />
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}
      </section>
    </>
  );
}
