import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isOvernightOn } from "@/lib/ai/claude";
import { getCurrentUser } from "@/lib/auth/session";
import { getNoteDigests, getTrackedResearch } from "@/lib/data/research";
import { formatDate } from "@/lib/format";
import { pendingClient } from "@/lib/supabase/pending";

export const metadata: Metadata = { title: "Research · Clinic Hub" };

/**
 * How a marker moved after patients started a medicine or supplement, from patients who agreed to
 * anonymised research only. Averages, no names, and nothing shown for fewer than five patients.
 */
export default async function ResearchPage({ searchParams }: { searchParams: Promise<{ medicine?: string; marker?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "admin")) redirect("/clinic");
  const query = await searchParams;
  const medicine = (query.medicine ?? "").trim().slice(0, 60);
  const marker = (query.marker ?? "").trim().slice(0, 60);
  const supabase = await pendingClient();
  const [consented, outcomes] = await Promise.all([
    supabase.rpc("research_consent_count", {} as Record<PropertyKey, never>),
    medicine.length >= 3 && marker.length >= 2 ? supabase.rpc("research_outcomes", { _medicine: medicine, _marker: marker }) : Promise.resolve(null),
  ]);
  const rows = outcomes?.data ?? [];
  const isDoctor = user.roles.includes("doctor");
  const [tracked, digests] = await Promise.all([getTrackedResearch(), isDoctor ? getNoteDigests() : Promise.resolve([])]);
  const signed = (n: number | null, unit: string | null) => (n === null ? "Fewer than 5" : `${n > 0 ? "+" : n < 0 ? "\u2212" : ""}${Math.abs(n)} ${unit ?? ""}`.trim());

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Research "
        accent="outcomes"
        description={`${consented.data === null || consented.error ? "From the patients" : `From the ${consented.data} ${consented.data === 1 ? "patient" : "patients"}`} who agreed to anonymised research. Each patient's start is when the medicine or supplement first appears on their record; the baseline is their latest result in the six months before.`}
      />
      <form method="get" action="/clinic/research" className="mb-6 flex flex-wrap items-end gap-3">
        <Field id="research-medicine" label="Medicine or supplement">
          <Input id="research-medicine" name="medicine" defaultValue={medicine} placeholder="DHEA" maxLength={60} required minLength={3} />
        </Field>
        <Field id="research-marker" label="Marker">
          <Input id="research-marker" name="marker" defaultValue={marker} placeholder="DHEA-S" maxLength={60} required minLength={2} />
        </Field>
        <Button type="submit" variant="outline">
          Show
        </Button>
      </form>
      {!outcomes ? (
        <EmptyState>Choose a medicine or supplement and a marker to see how the marker moved.</EmptyState>
      ) : outcomes.error ? (
        <p role="alert" className="type-body text-status-danger">
          That could not be worked out just now. Check the names and try again.
        </p>
      ) : rows.length === 0 ? (
        <EmptyState>No consenting patients have both a result before starting and one afterwards.</EmptyState>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Patients</TableHead>
                <TableHead>Average</TableHead>
                <TableHead>Average change from before</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.timepoint}>
                  <TableCell>{r.timepoint}</TableCell>
                  <TableCell className="tabular-nums">{r.patients < 5 ? "Fewer than 5" : r.patients}</TableCell>
                  <TableCell className="tabular-nums">{r.average_value === null ? "Fewer than 5" : `${r.average_value} ${r.unit ?? ""}`}</TableCell>
                  <TableCell className="tabular-nums">
                    {r.timepoint === "Before" ? "" : r.average_change === null ? "Fewer than 5" : `${r.average_change > 0 ? "+" : ""}${r.average_change} ${r.unit ?? ""}`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="type-small mt-3 text-content-muted">An average of real patients, not a trial: other changes in their care, and who chose to start, also shape these figures.</p>
        </>
      )}

      <section aria-labelledby="tracked" className="mt-12 flex flex-col gap-4">
        <SectionHeader id="tracked" title="Tracked " accent="over time" />
        <p className="type-small max-w-[62ch] text-content-muted">
          Every night Clinic Hub works out these figures again for every medicine or supplement and marker, so they build up as more patients agree and more results arrive. Only pairs with five or more patients appear.
        </p>
        {tracked.length === 0 ? (
          <EmptyState>Nothing yet. Figures appear once five consenting patients have a result before starting something and one afterwards.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Medicine or supplement</TableHead>
                <TableHead>Marker</TableHead>
                <TableHead>Patients</TableHead>
                <TableHead>Change at about 3 months</TableHead>
                <TableHead>At about 6 months</TableHead>
                <TableHead>Followed since</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tracked.map((t) => (
                <TableRow key={`${t.medicine}-${t.marker}`}>
                  <TableCell>{t.medicine}</TableCell>
                  <TableCell>{t.marker}</TableCell>
                  <TableCell className="tabular-nums">
                    {t.patientsNow}
                    {t.patientsFirst !== t.patientsNow ? <span className="type-small text-content-muted"> ({t.patientsFirst} at first)</span> : null}
                  </TableCell>
                  <TableCell className="tabular-nums">{signed(t.change3, t.unit)}</TableCell>
                  <TableCell className="tabular-nums">{signed(t.change6, t.unit)}</TableCell>
                  <TableCell>{formatDate(t.firstOn)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      {isDoctor ? (
        <section aria-labelledby="digest" className="mt-12 flex flex-col gap-4">
          <SectionHeader id="digest" title="What the team is " accent="writing about" />
          <p className="type-small max-w-[62ch] text-content-muted">
            {isOvernightOn()
              ? "Each Monday Claude reads the week's signed notes, with each patient's own name, date of birth, contact details and clinic reference taken out, and lists the themes across patients. Other people named in a note, such as relatives, are not taken out."
              : "Switches on with the overnight setting, once the clinic's Anthropic account is set up and its data protection assessment covers it. Each Monday Claude will then read the week's signed notes, with each patient's own name, date of birth, contact details and clinic reference taken out, and list the themes across patients."}
          </p>
          {digests.length === 0 ? (
            <EmptyState>No digest yet.</EmptyState>
          ) : (
            digests.map((d, i) => (
              <details key={d.weekStart} open={i === 0} className="rounded-card border border-surface-border bg-surface-raised p-4">
                <summary className="type-card-title cursor-pointer">
                  Week of {formatDate(d.weekStart)} <span className="type-small text-content-muted">from {d.notesRead} notes</span>
                </summary>
                <ol className="mt-3 flex flex-col gap-3">
                  {d.items.map((item, j) => (
                    <li key={j}>
                      <h3 className="type-body font-semibold text-content">{item.theme}</h3>
                      <p className="type-small text-content-muted">{item.how_often}</p>
                      <p className="type-body">{item.detail}</p>
                    </li>
                  ))}
                </ol>
              </details>
            ))
          )}
        </section>
      ) : null}
    </>
  );
}
