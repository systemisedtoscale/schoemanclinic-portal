import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { LibraryForm } from "@/components/library/library-form";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { getMyStaffId } from "@/lib/data/patient-record";
import { libraryAccess } from "@/lib/library/access";
import { pendingClient } from "@/lib/supabase/pending";

export const metadata: Metadata = { title: "Add to the library · Clinic Hub" };

/** A new document, or with ?document= a new version of one, starting from the approved text. */
export default async function NewLibraryVersionPage({ searchParams }: { searchParams: Promise<{ document?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const access = libraryAccess(user.roles);
  if (!access.adds) redirect("/clinic/library");
  const { document: documentId } = await searchParams;
  let doc = null;
  if (documentId) {
    if (!z.uuid().safeParse(documentId).success) notFound();
    const [{ data }, staffId] = await Promise.all([
      (await pendingClient()).from("library_documents").select("*").eq("id", documentId).is("archived_at", null).maybeSingle(),
      getMyStaffId(user.id),
    ]);
    if (!data || !(access.admin || data.added_by === staffId)) notFound();
    doc = data;
  }

  return (
    <>
      <Link href={doc ? `/clinic/library/${doc.id}` : "/clinic/library"} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        {doc ? doc.title : "Library"}
      </Link>
      <PageHeader
        eyebrow="Clinical library"
        title={doc ? "New " : "Add to the "}
        accent={doc ? "version" : "library"}
        description={doc ? `The team keeps reading version ${doc.version_no} until this one is approved.` : "The team sees it once it has been approved. Until then only you and, once it is sent, the approver can read it."}
      />
      <LibraryForm
        approves={access.approves}
        document={doc ? { id: doc.id, versionNo: doc.version_no } : undefined}
        draft={doc ? { title: doc.title, kind: doc.kind, body: doc.body, tags: doc.tags, source: doc.source, useForAi: doc.use_for_ai } : undefined}
      />
    </>
  );
}
