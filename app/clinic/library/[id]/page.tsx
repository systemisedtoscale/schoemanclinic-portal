import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { LibraryActionButton } from "@/components/library/library-form";
import { LibraryReader } from "@/components/library/library-reader";
import { Button } from "@/components/ui/button";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { staffNames } from "@/lib/data/library";
import { getMyStaffId } from "@/lib/data/patient-record";
import { formatDate } from "@/lib/format";
import { libraryAccess } from "@/lib/library/access";
import { archiveLibraryDocument } from "@/lib/library/actions";
import { kindLabel, sectionLabel } from "@/lib/library/sections";
import { pendingClient } from "@/lib/supabase/pending";

export const metadata: Metadata = { title: "Library · Clinic Hub" };

/** One approved document. Its history of versions is for approvers. */
export default async function LibraryDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const access = libraryAccess(user.roles);
  const supabase = await pendingClient();
  const [{ data: doc }, staffId, history, names] = await Promise.all([
    supabase.from("library_documents").select("*").eq("id", id).is("archived_at", null).maybeSingle(),
    access.adds ? getMyStaffId(user.id) : null,
    access.approves ? supabase.from("library_versions").select("id, version_no, added_by, decided_by, decided_at").eq("document_id", id).eq("status", "approved").order("version_no", { ascending: false }) : null,
    access.approves ? staffNames() : new Map<string, string>(),
  ]);
  if (!doc) notFound();
  const revises = access.admin || (access.adds && doc.added_by === staffId);

  return (
    <>
      <Link href="/clinic/library" className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Library
      </Link>
      <PageHeader
        eyebrow={`${sectionLabel(doc.kind)} · ${kindLabel(doc.kind)}`}
        title={doc.title}
        description={[doc.source, `Version ${doc.version_no}, updated ${formatDate(doc.updated_at)}`, doc.use_for_ai ? "Used by the assistant" : "Not used by the assistant"].filter(Boolean).join(" · ")}
      >
        <div className="flex flex-wrap items-start gap-2">
          {revises ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/clinic/library/new?document=${doc.id}`}>Write a new version</Link>
            </Button>
          ) : null}
          {access.approves ? (
            <LibraryActionButton id={doc.id} action={archiveLibraryDocument} label="Archive" variant="destructive" confirmTitle={`Archive ${doc.title}?`} confirmText="It leaves the library and the assistant stops using it. It is kept in the history." />
          ) : null}
        </div>
      </PageHeader>
      <LibraryReader body={doc.body} />
      {access.approves ? (
        <section aria-labelledby="library-history" className="mt-16 flex flex-col gap-3 border-t border-surface-border pt-8">
          <SectionHeader id="library-history" title="Approved " accent="versions" />
          <ul className="type-small flex flex-col gap-1">
            {(history?.data ?? []).map((v) => (
              <li key={v.id}>
                <Link href={`/clinic/library/versions/${v.id}`} className="underline underline-offset-4">Version {v.version_no}</Link>
                <span className="text-content-muted">
                  {" "}
                  by {names.get(v.added_by) ?? "a colleague"}
                  {v.decided_by && v.decided_at ? `, approved by ${names.get(v.decided_by) ?? "a colleague"} on ${formatDate(v.decided_at)}` : ", in the library before approval began"}
                </span>
              </li>
            ))}
          </ul>
          <p className="type-small max-w-[68ch] text-content-muted">
            The team can read the library but is offered no download, export or print, and a printed page leaves the text out. This deters copying. It cannot stop a screenshot, or someone selecting the text and copying it.
          </p>
        </section>
      ) : null}
    </>
  );
}
