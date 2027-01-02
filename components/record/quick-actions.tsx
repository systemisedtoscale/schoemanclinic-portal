"use client";

import * as React from "react";
import { ChevronRight, FileText, Leaf, Mic, NotebookPen, PanelRightClose, Pill, ShieldAlert, Stethoscope } from "lucide-react";
import Link from "next/link";

import { AddMedicationForm } from "@/components/prescriptions/forms";
import { AllergyForm, DiagnosisForm } from "@/components/record/forms";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type Kind = "allergy" | "medicine" | "supplement" | "diagnosis";

const SHEETS: Record<Kind, { title: string; description: string }> = {
  allergy: { title: "Add an allergy", description: "It shows on the record straight away." },
  medicine: { title: "Add a medicine", description: "With how long the supply lasts, so the patient is reminded before it runs out." },
  supplement: { title: "Add a supplement", description: "With how long the supply lasts, so the patient is reminded before it runs out." },
  diagnosis: { title: "Add a working diagnosis", description: "It shows under Working diagnoses on the record." },
};

const itemClass =
  "flex items-center gap-2 rounded-control border border-surface-border bg-surface-raised px-3 py-2 text-content no-underline transition-colors duration-150 ease-out hover:border-secondary-border hover:bg-surface-selected xl:flex-col xl:gap-1 xl:px-2 xl:py-3";

const HIDDEN_KEY = "clinic-hub.record-menu-hidden";
const HIDDEN_EVENT = "clinic-hub:record-menu";

function subscribeHidden(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(HIDDEN_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(HIDDEN_EVENT, onChange);
  };
}

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}
/**
 * Adding to the record without scrolling: a note, an allergy, a medicine, a supplement or a
 * diagnosis. On wide screens it is a menu fixed to the right edge, and the app shell keeps the page
 * clear of it (`data-record-menu`); on smaller ones a row under the header. Each opens its form at the side, and only the actions the person may take are shown (the
 * database decides again when they save). On a smaller computer the menu can be hidden, and the choice
 * is remembered on that computer.
 */
export function RecordQuickActions({
  patientId,
  today,
  listNames,
  canNote,
  canRecord,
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
  canRecord: boolean;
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
  const hidden = React.useSyncExternalStore(subscribeHidden, readHidden, () => false);
  const choose = (value: boolean) => {
    try {
      window.localStorage.setItem(HIDDEN_KEY, value ? "1" : "0");
    } catch {
      // Storage blocked: the choice is not remembered and the menu keeps its state.
    }
    window.dispatchEvent(new Event(HIDDEN_EVENT));
  };
  const items: { kind: Kind | "note" | "record" | "prescription"; label: string; icon: React.ElementType; show: boolean }[] = [
    { kind: "note", label: "Note", icon: NotebookPen, show: canNote },
    { kind: "record", label: "Record call", icon: Mic, show: canRecord },
    { kind: "allergy", label: "Allergy", icon: ShieldAlert, show: canAllergy },
    { kind: "medicine", label: "Medicine", icon: Pill, show: canPrescribe },
    { kind: "supplement", label: "Supplement", icon: Leaf, show: canPrescribe },
    { kind: "diagnosis", label: "Working diagnosis", icon: Stethoscope, show: canDiagnose },
    { kind: "prescription", label: "Prescription", icon: FileText, show: canPrescribe },
  ];
  const shown = items.filter((i) => i.show);
  if (shown.length === 0) return null;

  return (
    <>
      {hidden ? (
        <button
          type="button"
          data-record-menu="closed"
          onClick={() => choose(false)}
          className={cn(itemClass, "type-small mb-6 cursor-pointer xl:fixed xl:top-1/2 xl:right-4 xl:z-30 xl:mb-0 xl:-translate-y-1/2")}
          aria-label="Show the add menu"
        >
          <ChevronRight className="size-4 rotate-180" aria-hidden />
          Add
        </button>
      ) : null}
      <nav
        aria-label="Add to the record"
        data-record-menu={hidden ? undefined : "open"}
        hidden={hidden}
        className="mb-6 flex flex-wrap gap-2 xl:fixed xl:w-24 xl:text-center xl:top-1/2 xl:right-4 xl:z-30 xl:mb-0 xl:-translate-y-1/2 xl:flex-col xl:gap-1.5 [&[hidden]]:hidden"
      >
        <span className="type-eyebrow self-center text-content-muted xl:self-auto xl:text-center">Add</span>
        {shown.map((item) =>
          item.kind === "prescription" ? (
            <Link key={item.kind} href={`/clinic/patients/${patientId}?tab=prescriptions`} className={cn(itemClass, "type-small")}>
              <item.icon className="size-4" aria-hidden />
              {item.label}
            </Link>
          ) : item.kind === "note" || item.kind === "record" ? (
            <a key={item.kind} href={item.kind === "note" ? "#write-note" : "#record-call"} className={cn(itemClass, "type-small")} onClick={() => {
                // The same link twice fires no hashchange: tell the record's tabs to open Notes anyway.
                window.setTimeout(() => window.dispatchEvent(new HashChangeEvent("hashchange")), 0);
                window.setTimeout(() => document.getElementById(item.kind === "note" ? "new-note-title" : "record-call")?.focus(), 300);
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
        <button type="button" onClick={() => choose(true)} className={cn(itemClass, "type-small cursor-pointer text-content-muted")} aria-label="Hide the add menu">
          <PanelRightClose className="size-4" aria-hidden />
          Hide
        </button>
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
