import Link from "next/link";
import { Check, CircleX, Clock, FlaskConical } from "lucide-react";

import { AddSpecialistTestForm, ArchiveSpecialistTestButton, UpdateSpecialistTestForm } from "@/components/specialist-tests/forms";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/page-header";
import { StatusPill } from "@/components/ui/status-pill";
import type { DocumentRow } from "@/lib/data/documents";
import type { SpecialistTest } from "@/lib/data/specialist-tests";
import { formatDate } from "@/lib/format";
import { TEST_CATEGORY_LABELS, TEST_PROVIDER_LABELS, TEST_STATUS_LABELS, type TestStatus } from "@/lib/specialist-tests/constants";

const PILL: Record<TestStatus, { tone: "neutral" | "info" | "warning" | "success" | "danger"; icon: typeof Clock }> = {
  ordered: { tone: "neutral", icon: Clock },
  kit_sent: { tone: "info", icon: Clock },
  sample_sent: { tone: "info", icon: FlaskConical },
  results_in: { tone: "warning", icon: FlaskConical },
  reviewed: { tone: "success", icon: Check },
  cancelled: { tone: "neutral", icon: CircleX },
};

export function SpecialistTestPill({ status }: { status: TestStatus }) {
  return <StatusPill tone={PILL[status].tone} icon={PILL[status].icon} label={TEST_STATUS_LABELS[status]} />;
}

export function providerLabel(t: Pick<SpecialistTest, "provider" | "providerName">) {
  return t.provider === "other" ? (t.providerName ?? "Another provider") : TEST_PROVIDER_LABELS[t.provider];
}

/** Line under a test: where it came from and the dates so far. */
function timeline(t: SpecialistTest) {
  return [
    `${providerLabel(t)} · ${TEST_CATEGORY_LABELS[t.category]}`,
    `ordered ${formatDate(t.orderedOn)}`,
    t.kitSentAt ? `kit sent ${formatDate(t.kitSentAt)}` : null,
    t.sampleSentAt ? `at the lab ${formatDate(t.sampleSentAt)}` : null,
    t.resultsAt ? `results ${formatDate(t.resultsAt)}` : null,
    t.reviewedAt ? `reviewed ${formatDate(t.reviewedAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Specialist tests on the record (Dr Schoeman, 16 December 2026): functional medicine investigations from
 * GutMap, Regenerus, Nordic and others, tracked from ordering to the report. Staff only.
 */
export function SpecialistTestsSection({
  patientId,
  tests,
  documents,
  canManage,
  isDoctor,
  today,
}: {
  patientId: string;
  tests: SpecialistTest[];
  documents: DocumentRow[];
  canManage: boolean;
  isDoctor: boolean;
  today: string;
}) {
  const reports = documents.filter((d) => d.reportType).map((d) => ({ id: d.id, label: `${d.title} (added ${formatDate(d.createdAt)})` }));
  const titles = new Map(documents.map((d) => [d.id, d.title]));
  return (
    <section aria-labelledby="specialist-tests" className="mb-12 flex flex-col gap-4">
      <SectionHeader id="specialist-tests" title="Specialist " accent="tests">
        <Link href="/clinic/specialist-tests" className="type-button-label text-content no-underline">
          All specialist tests
        </Link>
      </SectionHeader>
      {tests.length === 0 ? (
        <EmptyState>No specialist tests yet. Add gut, DNA, microbiome, DUTCH, mycotoxin or environmental tests here to track them until the report arrives.</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
          {tests.map((t) => (
            <li key={t.id} className="flex flex-col gap-3 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="type-body">{t.testName}</span>
                  <span className="type-small text-content-muted">{timeline(t)}</span>
                  {t.reportDocumentId ? (
                    <a href={`/clinic/documents/${t.reportDocumentId}`} target="_blank" rel="noopener noreferrer" className="type-small">
                      Report: {titles.get(t.reportDocumentId) ?? "open"}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : null}
                </div>
                <SpecialistTestPill status={t.status} />
              </div>
              {canManage ? (
                <details className="rounded-card border border-surface-border bg-surface-raised">
                  <summary className="type-body cursor-pointer px-4 py-3">
                    Update<span className="sr-only"> {t.testName}</span>
                  </summary>
                  <div className="flex flex-col gap-3 border-t border-surface-border p-4">
                    <UpdateSpecialistTestForm
                      testId={t.id}
                      patientId={patientId}
                      status={t.status}
                      reportDocumentId={t.reportDocumentId}
                      notes={t.notes}
                      reports={reports}
                      isDoctor={isDoctor}
                    />
                    <ArchiveSpecialistTestButton testId={t.id} patientId={patientId} name={t.testName} />
                  </div>
                </details>
              ) : t.notes ? (
                <p className="type-small text-content-muted">{t.notes}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <details className="rounded-card border border-surface-border bg-surface-raised">
          <summary className="type-body cursor-pointer px-4 py-3">Add a specialist test</summary>
          <div className="border-t border-surface-border p-4">
            <AddSpecialistTestForm patientId={patientId} today={today} />
          </div>
        </details>
      ) : null}
    </section>
  );
}
