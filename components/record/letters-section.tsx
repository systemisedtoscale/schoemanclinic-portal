import Link from "next/link";
import { Lock } from "lucide-react";

import { ArchiveDocumentButton, ShareDocumentButton, UploadDocumentForm } from "@/components/documents/forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/page-header";
import type { DocumentRow } from "@/lib/data/documents";
import type { LetterRow } from "@/lib/data/letters";
import { DOCUMENT_KIND_LABELS, UPLOAD_KINDS, type DocumentKind } from "@/lib/documents/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const listClass = "flex flex-col divide-y divide-surface-border border border-surface-border";

/** The folders of the menu, in order. Consultation and referral letters written here are listed in their own folder; referrals filed as documents join theirs. */
export const LETTER_FOLDERS = [
  { key: "consultation", label: "Consultation letters" },
  { key: "previous", label: "Previous letters" },
  { key: "referral", label: "Referral letters" },
  { key: "consultants", label: "From other consultants" },
  { key: "patient", label: "Patient records" },
] as const;
export type LetterFolder = (typeof LETTER_FOLDERS)[number]["key"];

export function isLetterFolder(value: unknown): value is LetterFolder {
  return LETTER_FOLDERS.some((f) => f.key === value);
}

type UploadKind = (typeof UPLOAD_KINDS)[number];
const FOLDER_KIND: Record<Exclude<LetterFolder, "consultation" | "patient">, UploadKind> & { patient: DocumentKind } = {
  previous: "letter",
  referral: "referral",
  consultants: "consultant_letter",
  patient: "patient_upload",
};

const EMPTY: Record<LetterFolder, string> = {
  consultation: "No consultation letters yet.",
  previous: "No previous letters filed.",
  referral: "No referral letters yet.",
  consultants: "No letters from other consultants filed yet.",
  patient: "The patient has not uploaded any records.",
};

/**
 * Letters and records on the overview, one menu for every kind: the clinic's own consultation letters, earlier
 * letters, referrals, letters received from other consultants, and what the patient uploaded. A document can be
 * shared with the patient from here; a letter written in Clinic Hub is opened first, where it is read, shared and sent.
 */
export function LettersSection({
  patientId,
  folder,
  letters,
  lettersFailed = false,
  documents,
  canManage,
}: {
  patientId: string;
  folder: LetterFolder;
  letters: LetterRow[];
  /** The letters could not be read: say so, rather than show "no letters". */
  lettersFailed?: boolean;
  documents: DocumentRow[];
  canManage: boolean;
}) {
  const real = documents.filter((d) => !d.reportType);
  // A signed consultation letter is filed as a document when shared; that copy belongs to the letter, not to "previous".
  const filed = new Map(real.filter((d) => d.letterId).map((d) => [d.letterId as string, d]));
  const lettersIn = (key: LetterFolder) => letters.filter((l) => l.kind === key);
  const documentsIn = (key: LetterFolder) => (key === "consultation" ? [] : real.filter((d) => !d.letterId && d.kind === FOLDER_KIND[key]));
  const shownLetters = lettersIn(folder);
  const shownDocuments = documentsIn(folder);
  const unread = lettersFailed && (folder === "consultation" || folder === "referral");
  // Staff can add to these folders; patient uploads come from the patient.
  const mayAdd = canManage && (folder === "previous" || folder === "referral" || folder === "consultants");

  return (
    <section id="letters" aria-labelledby="letters-title" className="mb-14 flex scroll-mt-6 flex-col gap-5">
      <SectionHeader id="letters-title" title="Letters and " accent="records">
        <Link href={`/clinic/patients/${patientId}/letters`} className="type-button-label text-content no-underline">
          All letters
        </Link>
      </SectionHeader>
      <nav aria-label="Letters and records" className="flex flex-wrap gap-2">
        {LETTER_FOLDERS.map((f) => (
          <Link
            key={f.key}
            href={`/clinic/patients/${patientId}?tab=overview&letters=${f.key}#letters`}
            aria-current={f.key === folder ? "true" : undefined}
            className={cn(
              "type-small border px-4 py-2 text-content no-underline hover:border-secondary-border",
              f.key === folder ? "border-secondary-border bg-surface-selected" : "border-surface-border bg-surface-raised",
            )}
          >
            {f.label} <span className="text-content-muted">({lettersIn(f.key).length + documentsIn(f.key).length})</span>
          </Link>
        ))}
      </nav>

      {unread ? <EmptyState>The {folder} letters could not be loaded. Please reload the page.</EmptyState> : null}
      {!unread && shownLetters.length + shownDocuments.length === 0 ? <EmptyState>{EMPTY[folder]}</EmptyState> : null}
      {shownLetters.length > 0 ? (
        <ul className={listClass}>
          {shownLetters.map((letter) => {
            const copy = filed.get(letter.id);
            return (
              <li key={letter.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <Link href={`/clinic/patients/${patientId}/letters/${letter.id}`} className="text-content underline underline-offset-2">
                  {formatDate(letter.letterDate)} · {letter.title}
                </Link>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="type-small text-content-muted">{letter.authorName}</span>
                  {letter.status === "signed" ? (
                    <Badge variant="neutral">
                      <Lock className="size-3" aria-hidden /> Signed
                    </Badge>
                  ) : (
                    <Badge variant="neutral">Draft</Badge>
                  )}
                  {letter.status === "signed" ? (
                    copy?.sharedWithPatient ? (
                      <Badge variant="neutral">Shared with the patient</Badge>
                    ) : (
                      <Link href={`/clinic/patients/${patientId}/letters/${letter.id}`} className="type-small text-content">
                        {letter.kind === "referral" ? "Open to send" : "Open to share"}
                      </Link>
                    )
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {shownDocuments.length > 0 ? (
        <ul className={listClass}>
          {shownDocuments.map((d) => {
            const manageable = canManage && (UPLOAD_KINDS as readonly string[]).includes(d.kind);
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span>
                  <a href={`/clinic/documents/${d.id}`} target="_blank" rel="noopener noreferrer" className="text-content">
                    {d.title}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <span className="type-small text-content-muted">
                    {" "}
                    · {DOCUMENT_KIND_LABELS[d.kind]} · {formatDate(d.createdAt)} · {d.sharedWithPatient ? "shared with the patient" : "not shared"}
                    {d.openedAt ? ` · opened ${formatDate(d.openedAt)}` : d.sharedWithPatient ? " · not opened yet" : ""}
                  </span>
                </span>
                {manageable ? (
                  <div className="flex items-start gap-2">
                    <ShareDocumentButton documentId={d.id} patientId={patientId} shared={d.sharedWithPatient} title={d.title} />
                    <ArchiveDocumentButton documentId={d.id} patientId={patientId} title={d.title} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {mayAdd ? (
        <Card>
          <CardHeader>
            <CardTitle>{folder === "consultants" ? "File a letter received" : "Add a document"}</CardTitle>
          </CardHeader>
          <CardContent>
            <UploadDocumentForm patientId={patientId} defaultKind={FOLDER_KIND[folder as "previous" | "referral" | "consultants"]} />
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}
