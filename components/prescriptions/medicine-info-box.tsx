"use client";

import * as React from "react";
import { ExternalLink } from "lucide-react";

import type { MedicineInfo } from "@/lib/medicines/info";

/**
 * Shown beside a medicine as the doctor types it: the NHS website's words on other medicines,
 * pregnancy, breastfeeding and side effects, the patient's current medicines and allergies to check
 * against, and the BNF one click away. It informs the doctor's check; it does not make it.
 */
export function MedicineInfoBox({ name, current, allergies }: { name: string; current: string[]; allergies: string[] }) {
  const [result, setResult] = React.useState<{ term: string; info: MedicineInfo | null; busy?: boolean } | null>(null);
  const term = name.trim();

  React.useEffect(() => {
    if (term.length < 3) return;
    let live = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch("/api/clinic/medicine-info", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: term }), signal: controller.signal, cache: "no-store" })
        .then(async (response): Promise<MedicineInfo | null | "busy"> => (response.status === 429 ? "busy" : response.ok ? ((await response.json()) as MedicineInfo | null) : null))
        .then((info) => {
          if (live) setResult(info === "busy" ? { term, info: null, busy: true } : { term, info });
        })
        .catch(() => {
          if (live) setResult({ term, info: null });
        });
    }, 600);
    return () => {
      live = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [term]);

  const loading = result?.term !== term;
  const info = loading ? null : (result?.info ?? null);

  if (term.length < 3) return null;

  return (
    <aside aria-label={`About ${term}`} className="flex flex-col gap-3 rounded-card border border-secondary-border bg-surface-raised p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-card-title">Before you add {term}</h3>
        {info ? (
          <span className="flex flex-wrap gap-4">
            <a href={info.bnfUrl} target="_blank" rel="noopener noreferrer" className="type-small inline-flex items-center gap-1">
              Check interactions in the BNF
              <ExternalLink className="size-3.5" aria-hidden />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <a href={info.nhsUrl} target="_blank" rel="noopener noreferrer" className="type-small inline-flex items-center gap-1">
              NHS website
              <ExternalLink className="size-3.5" aria-hidden />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </span>
        ) : null}
      </div>

      {current.length > 0 || allergies.length > 0 ? (
        <dl className="type-small grid gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
          {current.length > 0 ? (
            <>
              <dt className="text-content-muted">Already taking</dt>
              <dd>{current.join(", ")}</dd>
            </>
          ) : null}
          {allergies.length > 0 ? (
            <>
              <dt className="text-content-muted">Allergies</dt>
              <dd>{allergies.join(", ")}</dd>
            </>
          ) : null}
        </dl>
      ) : (
        <p className="type-small text-content-muted">No other medicines, supplements or allergies are recorded.</p>
      )}

      <p className="type-small text-content-muted" aria-live="polite">
        {loading ? "Looking it up on the NHS website…" : result?.busy ? "Too many look-ups just now. Check the BNF before adding it." : result && !result.info ? "The NHS website could not be reached. Check the BNF before adding it." : ""}
      </p>

      {info?.found && info.sections.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-surface-border pt-3">
          {info.sections.map((s) => (
            <details key={s.heading} open={/other medicines|interact/i.test(s.heading)}>
              <summary className="type-small cursor-pointer font-medium">{s.heading}</summary>
              <p className="type-small whitespace-pre-wrap pt-1 text-content-muted">{s.text}</p>
            </details>
          ))}
          <p className="type-small text-content-muted">
            From the{" "}
            <a href={info.nhsUrl} target="_blank" rel="noopener noreferrer">
              NHS website<span className="sr-only"> (opens in a new tab)</span>
            </a>
            . Check the BNF for interactions between specific medicines.
          </p>
        </div>
      ) : info?.found ? (
        <p className="type-small text-content-muted">The NHS website&apos;s page has nothing on other medicines, pregnancy or side effects. Check the BNF before adding it.</p>
      ) : info?.checked ? (
        <p className="type-small text-content-muted">The NHS website has no page under this name. Check the BNF before adding it.</p>
      ) : null}
    </aside>
  );
}
