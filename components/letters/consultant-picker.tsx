"use client";

import { useState } from "react";

import { useKeptSelect } from "@/components/letters/use-kept-select";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ContactRow } from "@/lib/data/contacts";
import { practises, SPECIALITIES, type Speciality } from "@/lib/letters/specialities";
import { consultantLines } from "@/lib/letters/sections";

/**
 * The consultant a referral letter is for, chosen by the doctor from the specialists and doctors in
 * Contacts. Signing copies their details into the letter, as they are in Contacts at that moment.
 */
export function ConsultantPicker({ list, chosenId, speciality = null, onChoose }: { list: ContactRow[]; chosenId: string | null; speciality?: Speciality | null; onChoose: (next: ContactRow | null, previous: ContactRow | null) => void }) {
  const find = (id: string | null) => list.find((c) => c.id === id) ?? null;
  const [id, setId] = useState(find(chosenId)?.id ?? "");
  const chosen = find(id);
  const select = useKeptSelect(id);
  const groups = new Map<string, ContactRow[]>();
  // The speciality mentioned in the recorded call comes first; everyone else can still be chosen.
  const matching = speciality ? list.filter((c) => practises(c.speciality, speciality)) : [];
  if (speciality && matching.length > 0) groups.set(`Mentioned in the call: ${SPECIALITIES[speciality].label}`, matching);
  for (const c of list.filter((c) => !matching.includes(c)).sort((a, b) => (a.speciality ?? "\uffff").localeCompare(b.speciality ?? "\uffff", "en-GB"))) {
    const key = c.speciality ?? "No speciality recorded";
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  return (
    <div className="flex flex-col gap-3 border border-surface-border bg-surface-sunken p-4">
      <input type="hidden" name="contactId" value={id} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="letter-consultant">Consultant</Label>
        <Select
          id="letter-consultant"
          ref={select}
          value={id}
          onChange={(event) => {
            onChoose(find(event.target.value), chosen);
            setId(event.target.value);
          }}
        >
          <option value="">Choose from Contacts</option>
          {[...groups].map(([speciality, people]) => (
            <optgroup key={speciality} label={speciality}>
              {people.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.organisation && c.organisation !== c.name ? `, ${c.organisation}` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>
      <div role="status">
      {chosen ? (
        <div>
          <p className="type-body">{chosen.name}</p>
          <p className="type-small whitespace-pre-line text-content-muted">{consultantLines(chosen) || "No speciality, hospital or address recorded."}</p>
          <p className="type-small text-content-muted">{chosen.email ? `Email for sending: ${chosen.email}` : "No email recorded, so the letter cannot be sent to them from Clinic Hub."}</p>
        </div>
      ) : chosenId && !find(chosenId) ? (
        <p className="type-small text-status-danger">The consultant chosen before is no longer listed in Contacts. Choose another.</p>
      ) : null}
      </div>
      {speciality && matching.length === 0 ? <p className="type-small">Nobody in Contacts is listed under {SPECIALITIES[speciality].label} yet.</p> : null}
      <p className="type-small text-content-muted">Specialists and doctors are kept under Contacts. A doctor, PA or admin adds someone who is missing.</p>
    </div>
  );
}
