import type { Database } from "@/lib/database.types";

/** "consultant_letter" is from 20270106120000_consultant_letters.sql, newer than the generated types. */
export type DocumentKind = Database["public"]["Enums"]["doc_kind"] | "consultant_letter";

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  letter: "Letter",
  lab_report: "Lab report",
  patient_upload: "Sent by the patient",
  referral: "Referral",
  consultant_letter: "Letter from another consultant",
  other: "Document",
};

/** What the team may upload from the record. Lab reports go through results, not here. */
export const UPLOAD_KINDS = ["letter", "referral", "consultant_letter", "other"] as const;

/** Specialist test reports, kept as documents of kind "other" with a type (Dr Schoeman's review, 9 December 2026). */
export const REPORT_TYPES = ["gut", "dutch", "oat", "dna", "toxins", "other_test"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  gut: "Gut (for example GutMap)",
  dutch: "DUTCH hormones",
  oat: "Organic acids (OAT)",
  dna: "DNA and genetics",
  toxins: "Environmental toxins",
  other_test: "Other specialist test",
};
