import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { FlagList } from "@/components/flags/flag-list";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { getFlaggedPatients } from "@/lib/data/flags";

export const metadata: Metadata = { title: "Flags · Clinic Hub" };

/** Every patient Clinic Hub has spotted something on, those with something new first. */
export default async function FlagsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Named patients and their findings across the clinic: for clinicians. Others see flags on each record.
  if (user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "nurse" || r === "health_coach")) redirect("/clinic");
  const { show } = await searchParams;
  const onlyNew = show !== "open";
  const patients = await getFlaggedPatients(onlyNew);
  const canMark = user.roles.some((r) => r === "doctor" || r === "nurse" || r === "health_coach");
  const total = patients.reduce((n, p) => n + p.flags.length, 0);

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="What Clinic Hub "
        accent="spotted"
        description="Each night Clinic Hub looks again at every patient with a new result or a newly signed note. A flag stays until the next results no longer show it; marking one Not relevant hides it until it comes back."
      >
        <nav aria-label="Show" className="flex items-center gap-2">
          <Button asChild size="sm" variant={onlyNew ? "primary" : "outline"}>
            <Link href="/clinic/flags" aria-current={onlyNew ? "page" : undefined}>
              New
            </Link>
          </Button>
          <Button asChild size="sm" variant={onlyNew ? "outline" : "primary"}>
            <Link href="/clinic/flags?show=open" aria-current={onlyNew ? undefined : "page"}>
              All open
            </Link>
          </Button>
        </nav>
      </PageHeader>
      {patients.length === 0 ? (
        <EmptyState>{onlyNew ? "Nothing new. Flags appear here the morning after new results or notes arrive." : "No open flags."}</EmptyState>
      ) : (
        <>
          <p className="type-small mb-4 text-content-muted">
            {total} {total === 1 ? "flag" : "flags"} on {patients.length} {patients.length === 1 ? "patient" : "patients"}.
          </p>
          {patients.map((p) => (
            <section key={p.patientId} aria-labelledby={`flags-${p.patientId}`} className="mb-8">
              <h2 id={`flags-${p.patientId}`} className="type-card-title mb-1">
                <Link href={`/clinic/patients/${p.patientId}`}>{p.name}</Link> <span className="type-small text-content-muted">{p.clinicRef}</span>
              </h2>
              <FlagList flags={p.flags} canMark={canMark} />
            </section>
          ))}
        </>
      )}
    </>
  );
}
