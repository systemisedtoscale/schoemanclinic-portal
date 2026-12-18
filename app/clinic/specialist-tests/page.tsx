import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { providerLabel, SpecialistTestPill } from "@/components/specialist-tests/section";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/session";
import { listOpenSpecialistTests, type OpenSpecialistTest } from "@/lib/data/specialist-tests";
import { todayInLondon } from "@/lib/calendar/time";
import { formatDate } from "@/lib/format";
import { GUTMAP_ORDER_URL } from "@/lib/orders/constants";
import { AWAITING_STATUSES, TEST_CATEGORY_LABELS } from "@/lib/specialist-tests/constants";

export const metadata: Metadata = { title: "Specialist tests · Clinic Hub" };

/** After this many days without results, a test is shown as overdue to chase. */
const CHASE_AFTER_DAYS = 28;

function daysSince(date: string, today: string) {
  return Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
}

function TestsTable({ tests, today, caption }: { tests: OpenSpecialistTest[]; today: string; caption: string }) {
  return (
    <Table>
      <caption className="sr-only">{caption}</caption>
      <TableHeader>
        <TableRow>
          <TableHead>Patient</TableHead>
          <TableHead>Test</TableHead>
          <TableHead>Ordered</TableHead>
          <TableHead>Where it is</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tests.map((t) => {
          const days = daysSince(t.orderedOn, today);
          const overdue = AWAITING_STATUSES.includes(t.status) && days > CHASE_AFTER_DAYS;
          return (
            <TableRow key={t.id}>
              <TableCell>
                <Link href={`/clinic/patients/${t.patientId}?tab=results#specialist-tests`}>{t.patientName}</Link>
                {t.clinicRef ? <span className="type-small block text-content-muted">{t.clinicRef}</span> : null}
              </TableCell>
              <TableCell>
                {t.testName}
                <span className="type-small block text-content-muted">
                  {providerLabel(t)} · {TEST_CATEGORY_LABELS[t.category]}
                </span>
              </TableCell>
              <TableCell>
                {formatDate(t.orderedOn)}
                <span className={overdue ? "type-small block text-status-warning" : "type-small block text-content-muted"}>
                  {days === 0 ? "today" : `${days} ${days === 1 ? "day" : "days"} ago`}
                  {overdue ? ", worth chasing" : ""}
                </span>
              </TableCell>
              <TableCell>
                <SpecialistTestPill status={t.status} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * Specialist tests across every patient the signed-in person can open: functional medicine investigations
 * waiting for results, and those whose results are in and wait for a doctor (Dr Schoeman, 16 December 2026).
 */
export default async function SpecialistTestsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "nurse" || r === "health_coach" || r === "pa" || r === "admin")) redirect("/clinic");
  const tests = await listOpenSpecialistTests();
  const today = todayInLondon();
  const awaiting = tests.filter((t) => AWAITING_STATUSES.includes(t.status));
  const resultsIn = tests.filter((t) => t.status === "results_in");

  return (
    <>
      <PageHeader
        eyebrow="Labs"
        title="Specialist "
        accent="tests"
        description="Gut, DNA, microbiome, DUTCH, mycotoxin and environmental tests from GutMap, Regenerus, Nordic and others. Add a test from the patient's record, move it on as the kit and sample go, and link the report when it arrives. A doctor marks it reviewed."
      >
        <a href={GUTMAP_ORDER_URL} target="_blank" rel="noopener noreferrer" className="type-button-label text-content no-underline">
          Order GutMap<span className="sr-only"> (opens their site in a new tab)</span>
        </a>
      </PageHeader>

      <section aria-labelledby="results-in" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="results-in" title="Results in, " accent="to review" />
        {resultsIn.length ? <TestsTable tests={resultsIn} today={today} caption="Specialist tests with results in, waiting for a doctor" /> : <EmptyState>Nothing waiting for review.</EmptyState>}
      </section>

      <section aria-labelledby="awaiting" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="awaiting" title="Waiting for " accent="results" />
        {awaiting.length ? (
          <TestsTable tests={awaiting} today={today} caption="Specialist tests waiting for results" />
        ) : (
          <EmptyState>No specialist tests are waiting for results.</EmptyState>
        )}
      </section>
    </>
  );
}
