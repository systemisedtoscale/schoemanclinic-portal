import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AskBox } from "@/components/ai/ask-box";
import { VersionStatus } from "@/components/library/version-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { isAssistantOn } from "@/lib/ai/claude";
import { getCurrentUser } from "@/lib/auth/session";
import { getOpenVersions, staffNames, type OpenVersion } from "@/lib/data/library";
import { getMyStaffId } from "@/lib/data/patient-record";
import { formatDate } from "@/lib/format";
import { libraryAccess } from "@/lib/library/access";
import { partId } from "@/lib/library/parts";
import { kindLabel, LIBRARY_SECTIONS, SECTION_KEYS, sectionLabel, type LibrarySection } from "@/lib/library/sections";
import { pendingClient } from "@/lib/supabase/pending";

export const metadata: Metadata = { title: "Library · Clinic Hub" };
export const maxDuration = 120;

const listClass = "flex flex-col divide-y divide-surface-border overflow-hidden rounded-card border border-surface-border bg-surface-raised";
const rowClass = "flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-content no-underline hover:bg-surface-sunken";

function Versions({ id, title, accent, versions, names }: { id: string; title: string; accent: string; versions: OpenVersion[]; names: Map<string, string> }) {
  if (versions.length === 0) return null;
  return (
    <section aria-labelledby={id} className="mb-10 flex flex-col gap-3">
      <SectionHeader id={id} title={title} accent={accent} />
      <ul className={listClass}>
        {versions.map((v) => (
          <li key={v.id}>
            <Link href={`/clinic/library/versions/${v.id}`} className={rowClass}>
              <span className="min-w-0">
                <span className="type-value block">{v.title}</span>
                <span className="type-small block text-content-muted">
                  {v.documentId ? "New version" : "New document"} · {sectionLabel(v.kind)} · {names.get(v.addedBy) ?? "A colleague"}, {formatDate(v.at)}
                </span>
              </span>
              <VersionStatus status={v.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The clinical library: approved protocols, prescriptions, evidence and training, which the assistant draws on. */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ section?: string; q?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const query = await searchParams;
  const section = SECTION_KEYS.find((key) => key === query.section) ?? null;
  const term = (typeof query.q === "string" ? query.q : "").trim().slice(0, 120);
  const access = libraryAccess(user.roles);
  const supabase = await pendingClient();
  const [found, papers, open, staffId, names] = await Promise.all([
    supabase.rpc("search_library", { _term: term, _kinds: section ? [...LIBRARY_SECTIONS[section].kinds] : null }),
    term ? supabase.rpc("search_library_papers", { _term: term, _topic: null, _offset: 0 }) : null,
    access.adds ? getOpenVersions() : [],
    access.adds ? getMyStaffId(user.id) : null,
    access.adds ? staffNames() : new Map<string, string>(),
  ]);
  const docs = found.data ?? [];
  const waiting = access.approves ? open.filter((v) => v.status === "waiting") : [];
  const mine = open.filter((v) => v.addedBy === staffId && !waiting.includes(v));
  const href = (key: LibrarySection | null) => {
    const params = new URLSearchParams({ ...(key ? { section: key } : {}), ...(term ? { q: term } : {}) });
    return `/clinic/library${params.size ? `?${params}` : ""}`;
  };

  return (
    <>
      <PageHeader eyebrow="Clinical" title="Clinical " accent="library" description="Treatment protocols, prescriptions, evidence and training, each approved before it appears here.">
        {access.adds ? (
          <Button asChild>
            <Link href="/clinic/library/new">Add to the library</Link>
          </Button>
        ) : null}
      </PageHeader>

      <Versions id="library-waiting" title="Waiting for your " accent="approval" versions={waiting} names={names} />
      <Versions id="library-mine" title="Your drafts and " accent="submissions" versions={mine} names={names} />

      {isAssistantOn() ? (
        <section aria-labelledby="ask-library" className="mb-10 flex flex-col gap-3">
          <SectionHeader id="ask-library" title="Ask the " accent="library" />
          <AskBox mode="library" placeholder="What does our protocol say about starting oestradiol after 60?" />
        </section>
      ) : null}

      <form action="/clinic/library" role="search" className="mb-4 flex items-end gap-2">
        {section ? <input type="hidden" name="section" value={section} /> : null}
        <Input type="search" name="q" defaultValue={term} maxLength={120} aria-label="Search the library and research papers" placeholder="Search titles, text, tags and research papers" className="flex-1" />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <nav aria-label="Sections" className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        {[null, ...SECTION_KEYS].map((key) => (
          <Link key={key ?? "all"} href={href(key)} aria-current={section === key ? "page" : undefined} className="type-small text-content-muted no-underline hover:text-content aria-[current=page]:text-content aria-[current=page]:underline aria-[current=page]:underline-offset-4">
            {key ? LIBRARY_SECTIONS[key].label : "All"}
          </Link>
        ))}
        <Link href="/clinic/library/papers" className="type-small">
          Research papers
        </Link>
      </nav>

      {found.error ? (
        <Alert variant="danger">
          <AlertDescription>The library could not be loaded. Please reload the page.</AlertDescription>
        </Alert>
      ) : docs.length === 0 ? (
        <EmptyState>{term || section ? "No document matches." : "Nothing has been approved yet. Approved documents appear here."}</EmptyState>
      ) : (
        <ul className={listClass}>
          {docs.map((d) => (
            <li key={d.id}>
              <Link href={`/clinic/library/${d.id}${term && d.part ? `#${partId(d.part)}` : ""}`} className={rowClass}>
                <span className="min-w-0">
                  <span className="type-value block">{d.title}</span>
                  <span className="type-small block text-content-muted">
                    {sectionLabel(d.kind)} · {kindLabel(d.kind)} · updated {formatDate(d.updated_at)}
                    {d.tags.length ? ` · ${d.tags.join(", ")}` : ""}
                  </span>
                  {term && d.snippet ? <span className="type-small mt-1 block text-content">…{d.snippet}…</span> : null}
                </span>
                {d.use_for_ai ? null : <Badge variant="outline">Not used by the assistant</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {papers?.data?.length ? (
        <section aria-labelledby="library-papers" className="mt-10 flex flex-col gap-3">
          <SectionHeader id="library-papers" title="Research " accent="papers">
            <Link href={`/clinic/library/papers?${new URLSearchParams({ q: term })}`} className="type-small">
              See all {papers.data[0]!.total.toLocaleString("en-GB")}
            </Link>
          </SectionHeader>
          <ul className={listClass}>
            {papers.data.slice(0, 5).map((p) => (
              <li key={p.id} className="px-4 py-3">
                <span className="type-value block">
                  {p.link ? (
                    <a href={p.link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                      {p.title}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    p.title
                  )}
                </span>
                <span className="type-small block text-content-muted">{[p.authors, p.year, p.journal].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
