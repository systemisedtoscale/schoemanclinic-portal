"use client";

import * as React from "react";
import { Search } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { searchPatients, type PatientSearchState } from "@/lib/diary/actions";
import { formatDate } from "@/lib/format";
import { searchTerms } from "@/lib/patients/search-terms";

/** How long to wait after the last key before searching. */
const PAUSE_MS = 300;

/** Find a patient, from any clinic screen. What is typed goes in the request body, never the address. */
function PatientFinder() {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [found, setFound] = React.useState<PatientSearchState>({});
  const [attempt, setAttempt] = React.useState(0);
  const ready = searchTerms(query) !== null;

  React.useEffect(() => {
    if (!open || !ready) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      const form = new FormData();
      form.set("q", query);
      const next = await searchPatients({}, form).catch((): PatientSearchState => ({ query, error: "We could not search. Please try again." }));
      if (current) setFound(next);
    }, PAUSE_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, query, ready, attempt]);

  function change(next: boolean) {
    setOpen(next);
    if (!next) {
      setQuery("");
      setFound({});
    }
  }

  const searching = ready && found.query !== query;
  const results = ready && !searching ? found.results : undefined;
  const error = ready && !searching ? found.error : undefined;

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Find a patient">
          <Search aria-hidden className="size-3.5" />
          <span className="hidden lg:inline">Find a patient</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Find a patient</DialogTitle>
          <DialogDescription>Search by name, clinic reference or date of birth, such as 14/03/1974.</DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          aria-label="Name, clinic reference or date of birth"
          value={query}
          maxLength={80}
          autoComplete="off"
          className="shrink-0"
          onChange={(event) => setQuery(event.target.value)}
        />
        <div aria-live="polite" className="type-small shrink-0 text-content-muted">
          {searching ? "Searching" : null}
          {error ? <span className="text-status-danger">{error}</span> : null}
          {results?.length === 0 ? "No patients match that." : null}
          {results && results.length > 0 && results.length < 25 ? `${results.length} ${results.length === 1 ? "patient" : "patients"} found.` : null}
          {results && results.length >= 25 ? "Showing the first 25. Type more to narrow it down." : null}
        </div>
        {error ? (
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFound({});
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </Button>
          </div>
        ) : null}
        {results && results.length > 0 ? (
          <ul className="flex min-h-0 flex-col divide-y divide-surface-border overflow-y-auto border border-surface-border">
            {results.map((patient) => (
              <li key={patient.id} className="shrink-0">
                <Link href={`/clinic/patients/${patient.id}`} onClick={() => change(false)} className="block px-4 py-2.5 hover:bg-surface-sunken">
                  <span className="type-value block text-content">{patient.name}</span>
                  <span className="type-small block text-content-muted">
                    {patient.clinicRef} · born {formatDate(patient.dateOfBirth)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export { PatientFinder };
