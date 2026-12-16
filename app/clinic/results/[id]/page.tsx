import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import { z } from "zod";

import { CommentsForm, ConfirmFeedForm, ReleaseForm, SignForm } from "@/components/results/review-forms";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { ResultStatusPill } from "@/components/ui/status-pill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/session";
import { getMyStaffId } from "@/lib/data/patient-record";
import { getFeedReport } from "@/lib/data/lab-feed";
import { getReport } from "@/lib/data/results";
import { MapCodeForm } from "@/components/results/feed-forms";
import { formatDate, formatLongDate, formatRange, formatTime } from "@/lib/format";
import { resultStatus, valueClass } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Report · The Schoeman Clinic" };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [report, user] = await Promise.all([getReport(id), getCurrentUser()]);
  if (!report) notFound();

  // Opening a patient's report is written to the activity log, once every ten minutes at most. If it
  // cannot be written the report is not shown: the clinic needs the log to be complete for CQC.
  const supabase = await createClient();
  const logged = await supabase.rpc("log_record_view", { _patient: report.patientId, _entity: "lab_reports", _entity_id: report.id });
  if (logged.error) throw new Error("Could not write to the activity log.");

  const isDoctor = Boolean(user?.roles.includes("doctor"));
  const released = report.releasedAt !== null;
  const myStaffId = isDoctor && user ? await getMyStaffId(user.id) : null;
  const signed = report.signoff !== null;
  // Comments are final once released; between sign-off and release only the doctor who signed changes them.
  const mayComment = isDoctor && !released && (!report.signoff || report.signoff.signedByStaffId === myStaffId);
  const comments = report.results.filter((r) => r.doctorComment);
  // A report from the TDL feed: everything the lab sent, including lines not mapped to a marker.
  const feed = await getFeedReport(report.id);
  const canMap = Boolean(user?.roles.some((role) => role === "pa" || role === "doctor"));
  const markers = feed && canMap && feed.unmapped.length ? ((await supabase.from("markers").select("id, name, unit").order("name")).data ?? []) : [];

  return (
    <>
      <Link href="/clinic/results" className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        All results
      </Link>
      <PageHeader
        eyebrow={`${report.clinicRef} · ${report.labName ?? "Lab report"}`}
        title={`${report.patientName} `}
        accent="results"
        description={`Sample taken ${report.sampleDate ? formatLongDate(report.sampleDate) : "on an unknown date"}. ${
          released
            ? `Released ${formatDate(report.releasedAt as string)}${report.releasedByName ? ` by ${report.releasedByName}` : ""}. ${report.openedAt ? `Opened by the patient side ${formatDate(report.openedAt)}.` : "Not opened yet."}`
            : signed
              ? "Signed off, not released: the patient cannot see it yet."
              : "Not released: the patient cannot see it yet."
        }`}
      >
        {report.fileUrl ? (
          <a href={report.fileUrl} target="_blank" rel="noopener noreferrer" className="type-button-label inline-flex items-center gap-2 text-content no-underline">
            <FileText className="size-4" aria-hidden />
            Open the lab&apos;s file
          </a>
        ) : null}
        {isDoctor && (signed || released) ? (
          <a href={`/clinic/patients/${report.patientId}/results-pdf?report=${report.id}`} className="type-button-label inline-flex items-center gap-2 text-content no-underline">
            <FileText className="size-4" aria-hidden />
            Export as PDF
          </a>
        ) : null}
      </PageHeader>

      {feed?.warnings.length ? (
        <Alert variant="warning" className="mb-6 max-w-3xl">
          <AlertDescription className="flex flex-col gap-3">
            {feed.warnings.map((w) => (
              <p key={w.warning}>
                {w.warning}
                {w.checked ? " (checked by a doctor)" : ""}.
              </p>
            ))}
            {!released && feed.warnings.some((w) => !w.checked) ? (
              isDoctor ? (
                <ConfirmFeedForm reportId={report.id} />
              ) : (
                <p>A doctor has to check these results before they can be released.</p>
              )
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Marker</TableHead>
            <TableHead>Value</TableHead>
            <TableHead>As reported</TableHead>
            <TableHead>Range</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {report.results.map((result) => {
            const status = resultStatus(result.flag);
            return (
              <TableRow key={result.id}>
                <TableCell>{result.markerName}</TableCell>
                <TableCell className={cn("tabular-nums", valueClass(status))}>
                  {result.value} {result.unit ?? ""}
                </TableCell>
                <TableCell className="tabular-nums text-content-muted">
                  {result.originalValue !== null ? `${result.originalValue} ${result.originalUnit ?? ""}` : "-"}
                </TableCell>
                <TableCell className="tabular-nums text-content-muted">{formatRange(result.refLow, result.refHigh)}</TableCell>
                <TableCell>{status ? <ResultStatusPill status={status} /> : null}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {feed ? (
        <section aria-labelledby="as-sent" className="mt-10">
          <SectionHeader id="as-sent" title="As the lab " accent="sent it" className="mb-3" />
          <p className="type-small mb-3 text-content-muted">
            Every line and comment from TDL. Lines marked “not in the results” are not in the table above or in trends: their code is not yet linked to a marker, their unit has no conversion, or the marker came twice. Read them here before releasing.
          </p>
          <div className="flex flex-col gap-6">
            {feed.tests.map((test, ti) => (
              <div key={`${test.name}-${ti}`} className="flex flex-col gap-2">
                <h3 className="type-card-title">{test.name}</h3>
                <ul className="flex flex-col divide-y divide-surface-border border-y border-surface-border">
                  {test.lines.map((line, li) => (
                    <li key={`${line.code}-${li}`} className="flex flex-col gap-1 py-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span>
                          {line.name}
                          {line.mapped ? null : <span className="type-small text-content-muted"> · not in the results</span>}
                        </span>
                        <span className="tabular-nums">
                          {line.value}
                          {line.unit ? ` ${line.unit}` : ""}
                          {line.range ? <span className="type-small text-content-muted"> ({line.range})</span> : null}
                          {line.abnormal ? <span className="type-small text-status-danger"> · flagged {line.abnormal}</span> : null}
                        </span>
                      </div>
                      {line.comments.length ? <p className="type-small whitespace-pre-line text-content-muted">{line.comments.join("\n")}</p> : null}
                    </li>
                  ))}
                </ul>
                {test.comments.length ? <p className="type-small whitespace-pre-line text-content-muted">{test.comments.join("\n")}</p> : null}
              </div>
            ))}
          </div>
          {canMap && feed.unmapped.length ? (
            <details className="mt-6 rounded-card border border-surface-border bg-surface-raised">
              <summary className="type-body cursor-pointer px-4 py-3">Link TDL codes to markers ({feed.unmapped.length})</summary>
              <div className="flex flex-col gap-3 border-t border-surface-border p-4">
                <p className="type-small text-content-muted">For reports that arrive from now on. This report keeps what it has.</p>
                {feed.unmapped.map((u) => (
                  <MapCodeForm key={u.code} code={u.code} name={u.name} reportId={report.id} markers={markers} />
                ))}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {released || signed ? (
        <section aria-labelledby="signoff" className="mt-10 max-w-3xl">
          <SectionHeader id="signoff" title="Doctor's " accent="sign-off" className="mb-3" />
          {report.signoff ? (
            <dl className="type-body grid gap-x-6 gap-y-2 border border-surface-border bg-surface-raised p-4 sm:grid-cols-[max-content_1fr]">
              <dt className="text-content-muted">Outcome</dt>
              <dd>{report.signoff.outcome === "action" ? "Action needed" : "No action needed"}</dd>
              {report.signoff.actionNote ? (
                <>
                  <dt className="text-content-muted">Action</dt>
                  <dd className="whitespace-pre-wrap">{report.signoff.actionNote}</dd>
                </>
              ) : null}
              <dt className="text-content-muted">Signed off by</dt>
              <dd>
                {report.signoff.signedByName}, {formatDate(report.signoff.signedAt)} at {formatTime(report.signoff.signedAt)}
              </dd>
              <dt className="text-content-muted">Ordered by</dt>
              <dd>
                {report.signoff.orderedByName ?? "No order: results from an outside lab or from the patient"}
                {report.signoff.byOtherDoctor ? <span className="text-content-muted"> · signed off by a different doctor</span> : null}
              </dd>
            </dl>
          ) : (
            <p className="type-body text-content-muted">Released before sign-offs were recorded.</p>
          )}
        </section>
      ) : null}

      {!mayComment && comments.length > 0 ? (
        <section aria-labelledby="written" className="mt-10 max-w-3xl">
          <SectionHeader id="written" title="Comments on " accent="markers" className="mb-3" />
          <dl className="type-body grid gap-x-6 gap-y-2 border border-surface-border bg-surface-raised p-4 sm:grid-cols-[max-content_1fr]">
            {comments.map((r) => (
              <Fragment key={r.id}>
                <dt className="text-content-muted">{r.markerName}</dt>
                <dd className="whitespace-pre-wrap">{r.doctorComment}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ) : null}

      {isDoctor ? (
        <div className="mt-10 grid max-w-3xl gap-10">
          {mayComment ? (
            <section aria-labelledby="comments">
              <SectionHeader id="comments" title="Comments on " accent="markers (optional)" className="mb-3" />
              <CommentsForm
                reportId={report.id}
                fields={report.results.map((r) => ({ id: r.id, name: r.markerName, comment: r.doctorComment }))}
              />
            </section>
          ) : null}
          {released ? null : signed ? (
            <section aria-labelledby="release">
              <SectionHeader id="release" title="Release to the " accent="patient" className="mb-3" />
              <ReleaseForm reportId={report.id} />
            </section>
          ) : (
            <section aria-labelledby="sign">
              <SectionHeader id="sign" title="Sign " accent="off" className="mb-3" />
              <SignForm reportId={report.id} orderedBy={report.orderedBy ? { name: report.orderedBy.name, isYou: report.orderedBy.staffId === myStaffId } : null} />
            </section>
          )}
        </div>
      ) : released ? null : (
        <Alert variant="info" className="mt-8 max-w-3xl">
          <AlertDescription>A doctor signs this report off and then releases it. Until it is released the patient cannot see it.</AlertDescription>
        </Alert>
      )}
    </>
  );
}
