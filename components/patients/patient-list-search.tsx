"use client";

import * as React from "react";
import { Search } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { matchesPatient, searchTerms } from "@/lib/patients/search-terms";

type Row = { id: string; name: string; clinicRef: string; dateOfBirth: string; row: React.ReactNode };

/** The patient list with a search box above it. It narrows the rows already here, so nothing typed leaves the screen. */
export function PatientListSearch({ rows }: { rows: Row[] }) {
  const [query, setQuery] = React.useState("");
  const terms = searchTerms(query);
  const visible = terms ? rows.filter((row) => matchesPatient(row, terms)) : rows;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-xl">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-content-muted" />
        <Input
          type="search"
          aria-label="Search the patient list"
          placeholder="Name, clinic reference or date of birth"
          value={query}
          maxLength={80}
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
          className="pl-9"
        />
      </div>
      <p role="status" className="sr-only">
        {terms ? `${visible.length} ${visible.length === 1 ? "patient matches" : "patients match"}.` : ""}
      </p>
      {visible.length === 0 ? (
        <EmptyState>No patients match that. Check the spelling, or try the date of birth.</EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Patient</TableHead>
              <TableHead>Date of birth</TableHead>
              <TableHead>Care team</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((row) => (
              <React.Fragment key={row.id}>{row.row}</React.Fragment>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
