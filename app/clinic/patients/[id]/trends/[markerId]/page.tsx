import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { TrendChart } from "@/components/results/trend-chart";
import { TrendFlags } from "@/components/trends/trend-parts";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { ResultStatusPill } from "@/components/ui/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/session";
import { getPatientRecord } from "@/lib/data/patient-record";
import { getPatientTrends } from "@/lib/data/trends";
import { formatDate, formatRange } from "@/lib/format";
import { resultStatus, valueClass } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "A marker over time · The Schoeman Clinic" };

/** One marker for one patient across every result, with the lab and whether each was released. */
export default async function PatientMarkerPage({ params }: { params: Promise<{ id: string; markerId: string }> }) {
  const { id, markerId } = await params;
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(markerId).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const record = await getPatientRecord(id);
  if (!record) notFound();
  const logged = await (await createClient()).rpc("log_record_view", { _patient: record.id, _entity: "patient_profiles" });
  if (logged.error) throw new Error("Could not write to the activity log.");
  const trend = (await getPatientTrends(record.id)).find((t) => t.markerId === markerId);
  if (!trend) notFound();
  const rows = [...trend.points, ...trend.otherUnits].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <Link href={`/clinic/patients/${record.id}/trends`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        All of {record.name}&apos;s trends
      </Link>
      <PageHeader
        eyebrow={record.clinicRef}
        title={`${trend.name} `}
        accent="over time"
        description={`${record.name}. ${trend.refLow !== null || trend.refHigh !== null ? `The latest range is ${formatRange(trend.refLow, trend.refHigh)}${trend.unit ? ` ${trend.unit}` : ""}` : "No range is recorded for this marker"}; each result is coloured by the range its lab gave.`}
      />
      {trend.flags.length > 0 ? (
        <div className="mb-6">
          <TrendFlags trend={trend} />
        </div>
      ) : null}
      {trend.otherUnits.length > 0 ? (
        <p className="type-small mb-4 text-content-muted">
          {trend.otherUnits.length} {trend.otherUnits.length === 1 ? "result is" : "results are"} in another unit with no conversion set up, so {trend.otherUnits.length === 1 ? "it is" : "they are"} listed below but left out of the chart and the flags.
        </p>
      ) : null}
      {trend.points.length > 0 ? (
        <div className="max-w-3xl">
          <TrendChart points={trend.points} refLow={trend.refLow} refHigh={trend.refHigh} unit={trend.unit} name={trend.name} />
        </div>
      ) : null}

      <SectionHeader title="Every " accent="value" className="mt-10 mb-3" />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Taken</TableHead>
            <TableHead>Value</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Lab</TableHead>
            <TableHead>Patient sees it</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((point, index) => {
            const status = resultStatus(point.flag);
            return (
              <TableRow key={`${point.date}-${index}`}>
                <TableCell>
                  <Link href={`/clinic/results/${point.reportId}`}>{formatDate(point.date)}</Link>
                </TableCell>
                <TableCell className={cn("tabular-nums", valueClass(status))}>
                  {point.value} {point.unit ?? ""}
                </TableCell>
                <TableCell>{status ? <ResultStatusPill status={status} /> : null}</TableCell>
                <TableCell>{point.labName ?? "Not recorded"}</TableCell>
                <TableCell>{point.released ? "Yes" : "Not released"}</TableCell>
              </TableRow>
            );
          })}
          {trend.textValues.map((t, index) => (
            <TableRow key={`text-${t.date}-${index}`}>
              <TableCell>{formatDate(t.date)}</TableCell>
              <TableCell>{t.value}</TableCell>
              <TableCell />
              <TableCell />
              <TableCell />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
