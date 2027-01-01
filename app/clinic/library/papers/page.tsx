import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { LibraryActionButton } from "@/components/library/library-form";
import { PapersImportForm } from "@/components/library/papers-import";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { getCurrentUser } from "@/lib/auth/session";
import { libraryAccess } from "@/lib/library/access";
import { archivePaper } from "@/lib/library/actions";
import { pendingClient } from "@/lib/supabase/pending";

export const metadata: Metadata = { title: "Research papers · Clinic Hub" };

const PER_PAGE = 50;

/** References to research papers, searched by title, author, year, journal and topic. Approvers keep the list. */
export default async function LibraryPapersPage({ searchParams }: { searchParams: Promise<{ q?: string; topic?: string; page?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const access = libraryAccess(user.roles);
  const query = await searchParams;
  const term = (typeof query.q === "string" ? query.q : "").trim().slice(0, 120);
  const topic = typeof query.topic === "string" && query.topic ? query.topic.slice(0, 120) : null;
  const page = Math.min(Math.max(Number.parseInt(query.page ?? "1", 10) || 1, 1), 1000);
  const supabase = await pendingClient();
  const [found, topics] = await Promise.all([
    supabase.rpc("search_library_papers", { _term: term, _topic: topic, _offset: (page - 1) * PER_PAGE }),
    supabase.rpc("library_paper_topics"),
  ]);
  const papers = found.data ?? [];
  const total = papers[0]?.total ?? 0;
  const href = (to: number) => `/clinic/library/papers?${new URLSearchParams({ ...(term ? { q: term } : {}), ...(topic ? { topic } : {}), page: String(to) })}`;

  return (
    <>
      <Link href="/clinic/library" className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Library
      </Link>
      <PageHeader eyebrow="Clinical library" title="Research " accent="papers" description="References with a link to each paper where it is published. The papers themselves are not kept here, and the assistant does not read them." />

      <form action="/clinic/library/papers" role="search" className="mb-6 grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_240px_auto]">
        <Input type="search" name="q" defaultValue={term} maxLength={120} aria-label="Search papers" placeholder="Title, author, year, journal or topic" />
        <Select name="topic" defaultValue={topic ?? ""} aria-label="Topic">
          <option value="">Every topic</option>
          {(topics.data ?? []).map((t) => (
            <option key={t.topic} value={t.topic}>
              {t.topic} ({t.papers})
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      {found.error ? (
        <Alert variant="danger">
          <AlertDescription>The papers could not be loaded. Please reload the page.</AlertDescription>
        </Alert>
      ) : papers.length === 0 ? (
        <EmptyState>{term || topic || page > 1 ? "No paper matches." : "No papers are listed yet."}</EmptyState>
      ) : (
        <>
          <p className="type-small mb-3 text-content-muted">
            {total.toLocaleString("en-GB")} {total === 1 ? "paper" : "papers"}, newest first
          </p>
          <ul className="flex flex-col divide-y divide-surface-border overflow-hidden rounded-card border border-surface-border bg-surface-raised">
            {papers.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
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
                  <span className="type-small block text-content-muted">{[p.authors, p.year, p.journal, p.topic].filter(Boolean).join(" · ")}</span>
                </span>
                {access.approves ? (
                  <LibraryActionButton id={p.id} action={archivePaper} label="Remove" ariaLabel={`Remove ${p.title}`} variant="destructive" confirmTitle="Remove this paper?" confirmText={`${p.title} leaves the list. It is archived, not deleted.`} />
                ) : null}
              </li>
            ))}
          </ul>
          <nav aria-label="Pages" className="type-small mt-4 flex gap-5">
            {page > 1 ? <Link href={href(page - 1)}>Previous</Link> : null}
            {page * PER_PAGE < total ? <Link href={href(page + 1)}>Next</Link> : null}
          </nav>
        </>
      )}

      {access.approves ? (
        <Card className="mt-10">
          <CardHeader>
            <CardTitle>Import a list of papers</CardTitle>
          </CardHeader>
          <CardContent>
            <PapersImportForm />
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
