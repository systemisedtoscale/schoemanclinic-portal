"use client";

import * as React from "react";
import { Leaf, NotebookPen, Pill, ShieldAlert, Stethoscope } from "lucide-react";

import { AddMedicationForm } from "@/components/prescriptions/forms";
import { AllergyForm, DiagnosisForm } from "@/components/record/forms";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type Kind = "allergy" | "medicine" | "supplement" | "diagnosis";

const SHEETS: Record<Kind, { title: string; description: string }> = {
  allergy: { title: "Add an allergy", description: "It shows on the record straight away." },
  medicine: { title: "Add a medicine", description: "With how long the supply lasts, so the patient is reminded before it runs out." },
  supplement: { title: "Add a supplement", description: "With how long the supply lasts, so the patient is reminded before it runs out." },
  diagnosis: { title: "Add a diagnosis", description: "It shows under Diagnoses on the record." },
};

const itemClass =
  "flex items-center gap-2 rounded-control border border-surface-border bg-surface-raised px-3 py-2 text-content no-underline transition-colors duration-150 ease-out hover:border-secondary-border hover:bg-surface-selected xl:flex-col xl:gap-1 xl:px-2 xl:py-3";

/**
 * Adding to the record without scrolling: a note, an allergy, a medicine, a supplement or a
 * diagnosis. On wide screens it is a menu fixed to the right edge; on smaller ones a row under the
 * header. Each opens its form at the side, and only the actions the person may take are shown (the
 * database decides again when they save).
 */
export function RecordQuickActions({
  patientId,
  today,
  listNames,
  canNote,
  canAllergy,
  canPrescribe,
  canDiagnose,
  current,
  allergies,
  openFirst = null,
}: {
  patientId: string;
  today: string;
  listNames: string[];
  canNote: boolean;
  canAllergy: boolean;
  canPrescribe: boolean;
  canDiagnose: boolean;
  current: string[];
  allergies: string[];
  /** A form to open on arrival: the note's "Write prescription" shortcut opens the medicine form. */
  openFirst?: Kind | null;
}) {
  const [open, setOpen] = React.useState<Kind | null>(openFirst);
  // Arriving again with ?add=medicine (the header's Prescribe button) opens the form again.
  const [seen, setSeen] = React.useState(openFirst);
  if (openFirst !== seen) {
    setSeen(openFirst);
    if (openFirst) setOpen(openFirst);
  }
  const items: { kind: Kind | "note"; label: string; icon: React.ElementType; show: boolean }[] = [
    { kind: "note", label: "Note", icon: NotebookPen, show: canNote },
    { kind: "allergy", label: "Allergy", icon: ShieldAlert, show: canAllergy },
    { kind: "medicine", label: "Medicine", icon: Pill, show: canPrescribe },
    { kind: "supplement", label: "Supplement", icon: Leaf, show: canPrescribe },
    { kind: "diagnosis", label: "Diagnosis", icon: Stethoscope, show: canDiagnose },
  ];
  const shown = items.filter((i) => i.show);
  if (shown.length === 0) return null;

  return (
    <>
      <nav
        aria-label="Add to the record"
        className="mb-6 flex flex-wrap gap-2 xl:fixed xl:top-1/2 xl:right-4 xl:z-30 xl:mb-0 xl:-translate-y-1/2 xl:flex-col xl:gap-1.5"
      >
        <span className="type-eyebrow self-center text-content-muted xl:self-auto xl:text-center">Add</span>
        {shown.map((item) =>
          item.kind === "note" ? (
            <a key={item.kind} href="#write-note" className={cn(itemClass, "type-small")} onClick={() => {
                // The same link twice fires no hashchange: tell the record's tabs to open Notes anyway.
                window.setTimeout(() => window.dispatchEvent(new HashChangeEvent("hashchange")), 0);
                window.setTimeout(() => document.getElementById("new-note-title")?.focus(), 300);
              }}>
              <item.icon className="size-4" aria-hidden />
              {item.label}
            </a>
          ) : (
            <button key={item.kind} type="button" className={cn(itemClass, "type-small cursor-pointer")} onClick={() => setOpen(item.kind as Kind)}>
              <item.icon className="size-4" aria-hidden />
              {item.label}
            </button>
          ),
        )}
      </nav>

      <Sheet open={open !== null} onOpenChange={(value) => (value ? null : setOpen(null))}>
        <SheetContent>
          {open ? (
            <>
              <SheetHeader>
                <SheetTitle>{SHEETS[open].title}</SheetTitle>
                <SheetDescription>{SHEETS[open].description}</SheetDescription>
              </SheetHeader>
              {open === "allergy" ? <AllergyForm patientId={patientId} idPrefix="quick-" /> : null}
              {open === "diagnosis" ? <DiagnosisForm patientId={patientId} today={today} idPrefix="quick-" /> : null}
              {open === "medicine" || open === "supplement" ? (
                <AddMedicationForm key={open} patientId={patientId} today={today} listNames={listNames} idPrefix="quick-" current={current} allergies={allergies} defaultKind={open === "supplement" ? "supplement" : "prescription"} />
              ) : null}
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
