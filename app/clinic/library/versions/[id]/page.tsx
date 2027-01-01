import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { DeclineButton } from "@/components/library/decline-button";
import { LibraryActionButton, LibraryForm } from "@/components/library/library-form";
import { LibraryReader } from "@/components/library/library-reader";
import { VersionStatus } from "@/components/library/version-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { staffNames } from "@/lib/data/library";
import { getMyStaffId } from "@/lib/data/patient-record";
import { formatDate } from "@/lib/format";
import { libraryAccess } from "@/lib/library/access";
import { approveLibraryVersion, removeLibraryVersion, takeBackLibraryVersion } from "@/lib/library/actions";
import { comparedParts } from "@/lib/library/parts";
import { kindLabel, sectionLabel } from "@/lib/library/sections";
import { pendingClient } from "@/lib/supabase/pending";

export const metadata: Metadata = { title: "Library version · Clinic Hub" };

/** Markdown lines that are kept but never laid out: link and footnote definitions. */
const HIDDEN = /^ {0,3}\[[^\]]+\]:/m;

/** One version: its author writes, sends or takes it back; an approver reads it and decides. */
export default async function LibraryVersionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const access = libraryAccess(user.roles);
  const supabase = await pendingClient();
  const [{ data: version }, staffId, names] = await Promise.all([
    supabase.from("library_versions").select("*").eq("id", id).is("archived_at", null).maybeSingle(),
    getMyStaffId(user.id),
    staffNames(),
  ]);
  if (!version) notFound();
  const { data: current } = version.document_id
    ? await supabase.from("library_documents").select("id, title, body, version_no").eq("id", version.document_id).is("archived_at", null).maybeSingle()
    : { data: null };
  const own = version.added_by === staffId && access.adds;
  const editable = own && (version.status === "draft" || version.status === "declined");
  const waiting = version.status === "waiting" && version.submitted_at !== null;
  const gone = version.document_id !== null && !current;
  const compared = waiting && current ? comparedParts(current.body, version.body) : null;
  const movedOn = version.status !== "approved" && current && version.based_on !== current.version_no;

  return (
    <>
      <Link href="/clinic/library" className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Library
      </Link>
      <PageHeader
        eyebrow={`${version.version_no ? `Version ${version.version_no}` : version.document_id ? "New version" : "New document"} · ${sectionLabel(version.kind)} · ${kindLabel(version.kind)}`}
        title={version.title}
        description={[
          `By ${names.get(version.added_by) ?? "a colleague"}`,
          version.source,
          version.tags.join(", "),
          version.use_for_ai ? "The assistant may use it once approved" : "Not for the assistant",
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <VersionStatus status={version.status} />
      </PageHeader>

      <div className="mb-8 flex flex-col gap-4 empty:hidden">
        {version.decision_reason ? (
          <Alert variant="warning">
            <AlertDescription>
              {version.status === "declined" ? "Declined" : "Declined before"}
              {version.decided_by ? ` by ${names.get(version.decided_by) ?? "a colleague"}` : ""}
              {version.decided_at ? ` on ${formatDate(version.decided_at)}` : ""}: {version.decision_reason}
            </AlertDescription>
          </Alert>
        ) : null}
        {gone ? (
          <Alert variant="warning">
            <AlertDescription>The document this belongs to has been archived, so this version cannot be approved.</AlertDescription>
          </Alert>
        ) : null}
        {movedOn ? (
          <Alert variant="warning">
            <AlertDescription>
              This was not written from the current version: version {current.version_no} is what the team reads now. Approving it replaces that version, with anything that was added in it.
            </AlertDescription>
          </Alert>
        ) : null}

        {waiting && access.approves ? (
          <Card>
            <CardHeader>
              <CardTitle>Your decision</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="type-body">
                {current ? (
                  <>
                    The team reads <Link href={`/clinic/library/${current.id}`} className="underline underline-offset-4">version {current.version_no}</Link> until you approve this one. Every version is kept.
                  </>
                ) : (
                  "Nobody else on the team can read this until you approve it."
                )}
              </p>
              {compared ? (
                <ul className="type-body list-disc pl-5">
                  {compared.added.length ? <li>New parts: {compared.added.join("; ")}</li> : null}
                  {compared.changed.length ? <li>Changed: {compared.changed.join("; ")}</li> : null}
                  {compared.removed.length ? <li>Removed or renamed: {compared.removed.join("; ")}</li> : null}
                  {compared.added.length + compared.changed.length + compared.removed.length === 0 ? <li>{current!.body === version.body ? "The text is the same." : "The same parts, with their order or layout changed."} The title, section, tags, source or use by the assistant may have changed.</li> : null}
                </ul>
              ) : null}
              <p className="type-body">
                {HIDDEN.test(version.body) ? "Some lines, such as link or footnote notes, do not show in the laid-out text. " : ""}
                <a href="#exact-text" className="underline underline-offset-4">The exact text</a>, as it is kept and as the assistant reads it, is at the foot of this page.
              </p>
              <p className="type-small text-content-muted">
                Once approved, the team can read it but is offered no download, export or print. This deters copying. It cannot stop a screenshot, or someone selecting the text and copying it.
              </p>
              <div className="flex flex-wrap items-start gap-2">
                {gone ? null : (
                  <LibraryActionButton
                    id={version.id}
                    action={approveLibraryVersion}
                    fields={{ submittedAt: version.submitted_at!, live: String(current?.version_no ?? 0) }}
                    label="Approve"
                    variant="primary"
                    confirmTitle={`Approve ${version.title}?`}
                    confirmText={`The whole team can read it straight away${version.use_for_ai ? ", and the assistant starts using it" : ""}.`}
                  />
                )}
                <DeclineButton id={version.id} submittedAt={version.submitted_at!} />
              </div>
            </CardContent>
          </Card>
        ) : null}

        {own && version.status !== "approved" ? (
          <div className="flex flex-wrap items-start gap-2">
            {waiting ? (
              <LibraryActionButton id={version.id} action={takeBackLibraryVersion} label="Take back to change" confirmTitle="Take this back?" confirmText="It becomes a draft only you can see. Send it for approval again when it is ready." />
            ) : null}
            <LibraryActionButton id={version.id} action={removeLibraryVersion} label="Remove" variant="destructive" confirmTitle={`Remove ${version.title}?`} confirmText="It leaves your list and cannot be approved. What the team reads does not change." />
          </div>
        ) : null}
      </div>

      {editable ? (
        <>
          <LibraryForm
            versionId={version.id}
            approves={access.approves && !gone}
            draft={{ title: version.title, kind: version.kind, body: version.body, tags: version.tags, source: version.source, useForAi: version.use_for_ai }}
          />
          <h2 className="type-section-title mt-16 mb-6 border-t border-surface-border pt-8">How it will look, as last saved</h2>
        </>
      ) : null}
      <LibraryReader body={version.body} />
      {waiting && access.approves ? (
        <section aria-labelledby="exact-text" className="mt-16 border-t border-surface-border pt-8">
          <h2 id="exact-text" className="type-section-title mb-6">
            The exact text
          </h2>
          <pre className="type-small whitespace-pre-wrap break-words">{version.body}</pre>
        </section>
      ) : null}
    </>
  );
}
