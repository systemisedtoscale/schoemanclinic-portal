"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { Supplement } from "@/lib/data/supplements";
import { supplementDetail, supplementTitle, type SupplementLink } from "@/lib/supplements/links";

const MAX = 30;

const seen = (s: Supplement | undefined): SupplementLink[] => (s ? [{ id: s.id, name: s.name, brand: s.brand, supplier: s.supplier, link: s.link, code: s.discountCode }] : []);

/**
 * The supplements a letter links to, chosen one at a time by the doctor from the clinic's list.
 * Nothing is chosen for them. The choice is saved with the draft; the database copies the links.
 */
export function SupplementPicker({ list, chosen }: { list: Supplement[]; chosen: SupplementLink[] }) {
  const [ids, setIds] = useState(chosen.map((c) => c.id));
  const [next, setNext] = useState("");
  const [said, setSaid] = useState("");
  const select = useRef<HTMLSelectElement>(null);
  const byId = new Map(list.map((s) => [s.id, s]));
  const groups = new Map<string, Supplement[]>();
  for (const s of list) {
    if (ids.includes(s.id)) continue;
    const key = s.purpose ?? "Other";
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const note = next ? byId.get(next)?.staffNote : null;

  return (
    <div className="flex flex-col gap-3 border border-surface-border bg-surface-sunken p-4">
      {ids.map((id) => (
        <input key={id} type="hidden" name="supplementIds" value={id} />
      ))}
      {/* What the doctor sees here, so signing can tell when the list has changed since. */}
      <input type="hidden" name="supplementsSeen" value={JSON.stringify(ids.flatMap((id) => seen(byId.get(id))))} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="letter-supplement-choice">Supplements to link to, with the clinic&apos;s discount codes</Label>
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <Select id="letter-supplement-choice" ref={select} value={next} onChange={(event) => setNext(event.target.value)} aria-disabled={ids.length >= MAX || undefined}>
              <option value="">Choose from the list</option>
              {[...groups].map(([purpose, items]) => (
                <optgroup key={purpose} label={purpose}>
                  {items.map((s) => (
                    <option key={s.id} value={s.id}>
                      {supplementTitle(s)} ({s.supplier})
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!next || ids.length >= MAX}
            onClick={() => {
              setIds((current) => [...current, next]);
              setNext("");
              const added = byId.get(next);
              setSaid(added ? `${supplementTitle(added)} added to the letter.` : "");
            }}
          >
            Add to the letter
          </Button>
        </div>
        {note ? <p className="type-small text-content-muted">Note for you: {note}</p> : null}
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
      {ids.length > 0 ? (
        <ul className="flex flex-col divide-y divide-surface-border">
          {ids.map((id) => {
            const current = byId.get(id);
            const kept = chosen.find((c) => c.id === id);
            const title = current ? supplementTitle(current) : kept ? supplementTitle(kept) : "A supplement";
            return (
              <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="type-body">
                    {current ? (
                      <a href={current.link} target="_blank" rel="noopener noreferrer">
                        {title}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      title
                    )}
                  </p>
                  {current ? (
                    <p className="type-small text-content-muted">
                      {supplementDetail({ supplier: current.supplier, code: current.discountCode })}
                      {current.staffNote ? `. Note for you: ${current.staffNote}` : ""}
                    </p>
                  ) : (
                    <p className="type-small text-status-danger">No longer on the clinic&apos;s list. Remove it to save or sign.</p>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${title} from the letter`}
                  onClick={() => {
                    setIds((all) => all.filter((other) => other !== id));
                    setSaid(`${title} removed from the letter.`);
                    // This button goes with its row, so the keyboard returns to the list.
                    select.current?.focus();
                  }}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="type-small text-content-muted">None chosen. Each one you add is printed under Supplements, its name linking to the supplier.</p>
      )}
    </div>
  );
}
