import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { LetterEditor } from "@/components/letters/letter-forms";
import { LetterView } from "@/components/letters/letter-view";
import { SendToConsultantForm, SendToGpForm, ShareLetterForm } from "@/components/letters/share-letter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { getReferralSending, listConsultants } from "@/lib/data/contacts";
import { getLetterSpeciality } from "@/lib/data/referral-prompts";
import { getGpSending, getLetter, getLetterFiling, hasUnreleasedReport } from "@/lib/data/letters";
import { getMyStaffId, getPatientRecord } from "@/lib/data/patient-record";
import { listSupplements } from "@/lib/data/supplements";
import { isLetterDraftingOn } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { writesAboutResults } from "@/lib/letters/sections";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Letter · The Schoeman Clinic" };
// Drafting a letter from the note can take a minute.
export const maxDuration = 120;

export default async function LetterPage({ params }: { params: Promise<{ id: string; letterId: string }> }) {
  const { id, letterId } = await params;
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(letterId).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const record = await getPatientRecord(id);
  if (!record) notFound();

  const supabase = await createClient();
  const logged = await supabase.rpc("log_record_view", { _patient: record.id, _entity: "patient_profiles" });
  if (logged.error) throw new Error("Could not write to the activity log.");

  const letter = await getLetter(record.id, letterId);
  if (!letter) notFound();
  const filing = letter.status === "signed" ? await getLetterFiling(letter.id) : null;
  const canWrite = user.roles.includes("doctor");
  const mayShare = letter.status === "signed" && !filing && user.roles.some((r) => r === "doctor" || r === "pa");
  const unreleased = mayShare ? await hasUnreleasedReport(record.id) : false;
  const held = unreleased && (writesAboutResults(letter.content) || !canWrite);
  const editing = canWrite && letter.status === "draft" && letter.authorId === (await getMyStaffId(user.id));
  const referral = letter.kind === "referral";
  const supplements = editing && !referral ? await listSupplements() : [];
  const consultants = editing && referral ? await listConsultants() : [];
  const speciality = editing && referral ? await getLetterSpeciality(letter.id) : null;
  const mayGp = letter.status === "signed" && user.roles.some((r) => r === "doctor" || r === "pa");
  const gpSending = mayGp ? await getGpSending(record.id, letter.id) : null;

  const referralSending = mayGp && referral ? await getReferralSending(letter.id, letter.contactId) : null;
  const consultant = referralSending?.contact ?? null;
  const consultantEmail = consultant?.email ?? null;
  // The contact may have become someone else since signing: then it is not offered here.
  const renamed = consultant !== null && consultant.name !== letter.recipientName;
  const sentToConsultant = referralSending?.sendings.some((s) => s.outcome !== "failed" && s.email.toLowerCase() === consultantEmail?.toLowerCase()) ?? false;

  return (
    <>
      <Link href={`/clinic/patients/${record.id}/letters`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        All letters
      </Link>
      <PageHeader
        eyebrow={`${record.clinicRef} · ${letter.signedAt ? `Signed ${formatDate(letter.signedAt)}, final` : "Draft"}`}
        title={referral ? `${record.name} referral ` : `${record.name} `}
        accent="letter"
        description={letter.title}
      />

      {letter.note ? (
        <details className="mb-6 border border-surface-border bg-surface-raised px-4 py-3">
          <summary className="type-body cursor-pointer">Written from the note: {letter.note.title}</summary>
          <p className="type-body mt-3 whitespace-pre-wrap">{letter.note.body}</p>
        </details>
      ) : null}

      {editing ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit the letter</CardTitle>
          </CardHeader>
          <CardContent>
            <LetterEditor
              patientId={record.id}
              letterId={letter.id}
              kind={letter.kind}
              title={letter.title}
              letterDate={letter.letterDate}
              content={letter.content}
              consultants={consultants}
              contactId={letter.contactId}
              speciality={speciality}
              supplements={supplements}
              chosenSupplements={letter.supplements}
              canDraft={Boolean(letter.note) && isLetterDraftingOn()}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          {letter.status === "signed" ? (
            <div className="mb-6 flex flex-wrap items-start gap-4">
              <Button asChild variant="outline">
                <a href={`/clinic/patients/${record.id}/letters/${letter.id}/pdf`} target="_blank" rel="noopener noreferrer">
                  Open the PDF
                </a>
              </Button>
              {filing ? (
                <p className="type-body text-content-muted">
                  {filing.shared && filing.sharedAt ? `Shared with the patient on ${formatDate(filing.sharedAt)}.` : "In their documents, not shared."} Change this under documents on their record.
                </p>
              ) : held ? (
                <p className="type-body max-w-xl text-content-muted">
                  {writesAboutResults(letter.content)
                    ? "This letter writes about results, and a report for this patient is not released yet. It can be shared once it is."
                    : "A report for this patient is not released yet, so a doctor shares this letter."}
                </p>
              ) : mayShare ? (
                <ShareLetterForm patientId={record.id} letterId={letter.id} unreleased={unreleased} />
              ) : null}
            </div>
          ) : null}
          {referralSending ? (
            <div className="mb-6 flex flex-col gap-2 rounded-card border border-surface-border bg-surface-raised px-4 py-3">
              <h2 className="type-eyebrow text-content-muted">The consultant</h2>
              {referralSending.sendings.map((s) => (
                <p key={s.id} className={s.outcome === "failed" ? "type-small text-status-danger" : "type-small text-content"}>
                  {s.outcome === "sent" ? "Sent" : s.outcome === "failed" ? "Could not be sent" : "Being sent"} to {s.to} on {formatDate(s.at)}.
                </p>
              ))}
              {!consultant ? (
                <p className="type-small text-content-muted">{letter.recipientName} is no longer in Contacts, so the letter cannot be sent to them from here.</p>
              ) : renamed ? (
                <p className="type-small text-content-muted">
                  This letter is to {letter.recipientName}, and that contact is now {consultant.name}. Check Contacts before sending it.
                </p>
              ) : !consultantEmail ? (
                <p className="type-small text-content-muted">{consultant.name} has no email address. Add one under Contacts to send the letter.</p>
              ) : sentToConsultant ? null : (
                <SendToConsultantForm patientId={record.id} letterId={letter.id} contact={{ id: consultant.id, name: consultant.name, email: consultantEmail }} />
              )}
            </div>
          ) : null}
          {gpSending ? (
            <div className="mb-6 flex flex-col gap-2 rounded-card border border-surface-border bg-surface-raised px-4 py-3">
              <h2 className="type-eyebrow text-content-muted">Their GP</h2>
              {gpSending.sendings.map((s, i) => (
                <p key={`${s.at}-${i}`} className={s.outcome === "failed" ? "type-small text-status-danger" : "type-small text-content"}>
                  {s.outcome === "sent" ? "Sent" : s.outcome === "failed" ? "Could not be sent" : "Being sent"} to {s.to} on {formatDate(s.at)}.
                </p>
              ))}
              {gpSending.gp ? (
                gpSending.sendings.some((s) => s.outcome !== "failed" && s.email.toLowerCase() === gpSending.gpEmail?.toLowerCase()) ? null : <SendToGpForm patientId={record.id} letterId={letter.id} gp={gpSending.gp} />
              ) : (
                <p className="type-small text-content-muted">To send letters to their GP, a PA adds the GP&apos;s email and the patient&apos;s agreement under their contact details.</p>
              )}
            </div>
          ) : null}
          <LetterView letter={letter} patientName={record.name} />
        </>
      )}
    </>
  );
}
