import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { TrendRow } from "@/components/trends/trend-parts";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { Sparkline } from "@/components/ui/sparkline";
import { StatCard } from "@/components/ui/stat-card";
import { getCurrentUser } from "@/lib/auth/session";
import { getUpcomingAppointments } from "@/lib/data/appointments";
import { getReadings } from "@/lib/data/education";
import { getPatientFlags } from "@/lib/data/flags";
import { getClinicalSummary, getPatientRecord } from "@/lib/data/patient-record";
import { flaggedTrends, getPatientTrends } from "@/lib/data/trends";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { WEARABLE_METRICS, WEARABLE_METRIC_KEYS, type WearableMetric } from "@/lib/wearables/metrics";

export const metadata: Metadata = { title: "Summary · The Schoeman Clinic" };

const DAY = 86_400_000;

type MetricSummary = { metric: WearableMetric; latest: number; latestOn: string; recent: number | null; before: number | null; values: number[] };

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const shown = (value: number) => (Math.abs(value) >= 100 ? Math.round(value).toLocaleString("en-GB") : String(Math.round(value * 10) / 10));

/** Each metric's latest reading, its last 7 days against the 30 before, and its line over 90 days. */
function summarise(readings: { metric: WearableMetric; value: number; measuredOn: string }[], today: number): MetricSummary[] {
  return WEARABLE_METRIC_KEYS.flatMap((metric) => {
    const rows = readings.filter((r) => r.metric === metric).sort((a, b) => a.measuredOn.localeCompare(b.measuredOn));
    if (rows.length === 0) return [];
    const age = (r: { measuredOn: string }) => (today - new Date(`${r.measuredOn}T00:00:00Z`).getTime()) / DAY;
    const latest = rows[rows.length - 1]!;
    return [
      {
        metric,
        latest: latest.value,
        latestOn: latest.measuredOn,
        recent: average(rows.filter((r) => age(r) <= 7).map((r) => r.value)),
        before: average(rows.filter((r) => age(r) > 7 && age(r) <= 37).map((r) => r.value)),
        values: rows.filter((r) => age(r) <= 90).map((r) => r.value),
      },
    ];
  });
}

/**
 * A patient's summary at a glance for the doctor: wearable readings, blood results that need a look,
 * open flags and what they take, with the record one click away (Dr Schoeman's review, 9 December 2026).
 */
export default async function PatientDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const record = await getPatientRecord(id);
  if (!record) notFound();
  const logged = await (await createClient()).rpc("log_record_view", { _patient: record.id, _entity: "patient_profiles" });
  if (logged.error) throw new Error("Could not write to the activity log.");

  const [readings, trends, flags, summary, appointments] = await Promise.all([
    getReadings(record.id, 1500),
    getPatientTrends(record.id).catch(() => []),
    getPatientFlags(record.id),
    getClinicalSummary(record.id),
    getUpcomingAppointments(record.id),
  ]);
  const flagged = flaggedTrends(trends);
  const outNow = trends.filter((t) => t.flags.some((f) => f.kind === "out_now")).length;
  // The server's clock, once per request, for "the last 7 days".
  // eslint-disable-next-line react-hooks/purity
  const today = Date.now();
  const metrics = summarise(readings, today);
  const activeMeds = summary.medications.filter((m) => m.status === "active");
  const activeDiagnoses = summary.diagnoses.filter((d) => d.status !== "resolved");
  const next = appointments[0];
  const href = (markerId: string) => `/clinic/patients/${record.id}/trends/${markerId}`;

  return (
    <>
      <Link href={`/clinic/patients/${record.id}`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Back to the record
      </Link>
      <PageHeader eyebrow={record.clinicRef} title={`${record.name} `} accent="at a glance" description={`Born ${formatDate(record.dateOfBirth)}. Wearable readings, results that need a look and what they take, on one page.`} />

      <div className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Markers needing a look" value={String(flagged.length)} />
        <StatCard label="Out of range now" value={String(outNow)} />
        <StatCard label="Open flags" value={String(flags.length)} />
        <StatCard label="Next appointment" value={next ? formatDate(next.startsAt) : "None booked"} />
      </div>

      <section aria-labelledby="wearables" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="wearables" title="Wearable " accent="readings" />
        {metrics.length === 0 ? (
          <EmptyState>No wearable readings yet. They appear here once the patient connects a device or adds readings.</EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {metrics.map((m) => {
              const info = WEARABLE_METRICS[m.metric];
              const change = m.recent !== null && m.before !== null && m.before !== 0 ? ((m.recent - m.before) / Math.abs(m.before)) * 100 : null;
              return (
                <li key={m.metric}>
                  <Card className="h-full gap-2">
                    <span className="type-eyebrow text-content-muted">{info.label}</span>
                    <span className="flex items-end justify-between gap-3">
                      <span className="type-value tabular-nums">
                        {shown(m.latest)} <span className="type-small text-content-muted">{info.unit}</span>
                      </span>
                      <Sparkline values={m.values} width={110} />
                    </span>
                    <span className="type-small text-content-muted">
                      Latest {formatDate(m.latestOn)}
                      {change !== null && Math.abs(change) >= 1
                        ? ` · last 7 days ${change > 0 ? "up" : "down"} ${Math.abs(Math.round(change))}% on the month before`
                        : m.recent !== null && m.before !== null
                          ? " · steady on the month before"
                          : ""}
                    </span>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="bloods" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="bloods" title="Blood results " accent="over time">
          <Link href={`/clinic/patients/${record.id}/trends`} className="type-button-label text-content no-underline">
            All trends ({trends.length})
          </Link>
        </SectionHeader>
        {trends.length === 0 ? (
          <EmptyState>No results yet.</EmptyState>
        ) : flagged.length === 0 ? (
          <p className="type-small text-content-muted">None of the {trends.length} markers is out of range, drifting or close to the edge of its range.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border">
            {flagged.map((t) => (
              <TrendRow key={t.markerId} trend={t} href={href(t.markerId)} />
            ))}
          </ul>
        )}
      </section>

      <div className="mb-12 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="taking" className="flex flex-col gap-4">
          <SectionHeader id="taking" title="Taking " accent="now" />
          {activeMeds.length === 0 ? (
            <EmptyState>No medicines or supplements recorded.</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
              {activeMeds.map((m) => (
                <li key={m.id} className="px-4 py-2">
                  {m.name}
                  <span className="type-small text-content-muted">
                    {m.dose ? ` · ${m.dose}` : ""} · {m.kind === "supplement" ? "supplement" : "prescription"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="diagnoses" className="flex flex-col gap-4">
          <SectionHeader id="diagnoses" title="Diagnoses" />
          {activeDiagnoses.length === 0 ? (
            <EmptyState>No open diagnoses.</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
              {activeDiagnoses.map((d) => (
                <li key={d.id} className="px-4 py-2">
                  {d.label}
                  {d.diagnosedOn ? <span className="type-small text-content-muted"> · {formatDate(d.diagnosedOn)}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
