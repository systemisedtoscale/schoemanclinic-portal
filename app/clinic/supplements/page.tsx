import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SupplementArchiveButton, SupplementForm } from "@/components/supplements/supplement-forms";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { listSupplements, type Supplement } from "@/lib/data/supplements";
import { supplementTitle } from "@/lib/supplements/links";

export const metadata: Metadata = { title: "Supplements · Clinic Hub" };

const NO_PURPOSE = "Other";

/** The supplements the clinic recommends and where to buy them. The team reads it; doctors and admins keep it. */
export default async function SupplementsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const keeps = user.roles.some((r) => r === "doctor" || r === "admin");
  const [current, removed] = await Promise.all([listSupplements(), keeps ? listSupplements({ archived: true }) : Promise.resolve([])]);

  const groups = new Map<string, Supplement[]>();
  for (const item of current) {
    const key = item.purpose ?? NO_PURPOSE;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const suppliers = [...new Set(current.map((s) => s.supplier))].sort((a, b) => a.localeCompare(b, "en-GB"));

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Supplement "
        accent="list"
        description="What the clinic recommends and where patients can buy it. A doctor writing a letter chooses from this list, and the letter links each product to its supplier with the clinic's discount code."
      />
      {keeps ? (
        <Card className="mb-12">
          <CardHeader>
            <CardTitle>Add a supplement</CardTitle>
          </CardHeader>
          <CardContent>
            <SupplementForm purposes={[...groups.keys()].filter((p) => p !== NO_PURPOSE)} suppliers={suppliers} />
          </CardContent>
        </Card>
      ) : null}
      {current.length === 0 ? <EmptyState>Nothing on the list yet.</EmptyState> : null}
      {[...groups].map(([purpose, items], index) => (
        <section key={purpose} aria-labelledby={`supplements-${index}`} className="mb-10 flex flex-col gap-4">
          <SectionHeader id={`supplements-${index}`} title={purpose} />
          <ul className="flex flex-col divide-y divide-surface-border rounded-card border border-surface-border bg-surface-raised">
            {items.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="type-body">
                    <a href={s.link} target="_blank" rel="noopener noreferrer">
                      {supplementTitle(s)}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </p>
                  <p className="type-small text-content-muted">
                    {s.supplier}
                    {s.discountCode ? ` · code ${s.discountCode}` : " · no code"}
                  </p>
                  {s.staffNote ? <p className="type-small text-content-muted">{s.staffNote}</p> : null}
                </div>
                {keeps ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/clinic/supplements/${s.id}`} prefetch={false} aria-label={`Change ${supplementTitle(s)}`}>
                        Change
                      </Link>
                    </Button>
                    <SupplementArchiveButton id={s.id} name={supplementTitle(s)} archived={false} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {removed.length > 0 ? (
        <section aria-labelledby="supplements-removed" className="flex flex-col gap-4">
          <SectionHeader id="supplements-removed" title="Taken " accent="off" />
          <ul className="flex flex-col divide-y divide-surface-border rounded-card border border-surface-border bg-surface-raised">
            {removed.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span className="type-body text-content-muted">{supplementTitle(s)}</span>
                <SupplementArchiveButton id={s.id} name={supplementTitle(s)} archived />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
