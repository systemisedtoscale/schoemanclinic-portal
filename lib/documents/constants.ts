import type { Database } from "@/lib/database.types";

export type DocumentKind = Database["public"]["Enums"]["doc_kind"];

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  letter: "Letter",
  lab_report: "Lab report",
  patient_upload: "Sent by the patient",
  referral: "Referral",
  other: "Document",
};

/** What the team may upload from the record. Lab reports go through results, not here. */
export const UPLOAD_KINDS = ["letter", "referral", "other"] as const;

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
