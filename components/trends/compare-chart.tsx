"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export type CompareSeries = {
  markerId: string;
  name: string;
  category: string;
  unit: string | null;
  points: { date: string; value: number }[];
};

const W = 720;
const H = 320;
const PAD = { top: 20, right: 20, bottom: 36, left: 52 };
const MAX_SELECTED = 6;

/** Line colours from the tokens, each with its own dash so no line depends on colour alone. */
const LINES = [
  { stroke: "stroke-secondary", fill: "fill-secondary", dash: undefined },
  { stroke: "stroke-content", fill: "fill-content", dash: "6 4" },
  { stroke: "stroke-status-info", fill: "fill-status-info", dash: undefined },
  { stroke: "stroke-status-success", fill: "fill-status-success", dash: "2 4" },
  { stroke: "stroke-status-warning", fill: "fill-status-warning", dash: "10 4 2 4" },
  { stroke: "stroke-accent", fill: "fill-accent", dash: "1 5" },
] as const;

function label(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(Math.abs(n) < 10 ? 2 : 1);
}

/**
 * Choose which markers to show and compare. Markers have different units, so by default each line is drawn on
 * its own scale, from its lowest to its highest value; the real values are in the key and the table under the
 * chart. Markers that share a unit can also be drawn on one common scale.
 */
export function CompareChart({ series }: { series: CompareSeries[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [scale, setScale] = useState<"own" | "common">("own");
  const [query, setQuery] = useState("");

  const chosen = useMemo(() => selected.map((id) => series.find((s) => s.markerId === id)).filter((s): s is CompareSeries => Boolean(s)), [selected, series]);
  const units = new Set(chosen.map((s) => s.unit ?? ""));
  const canShareScale = chosen.length > 1 && units.size === 1;
  const mode = scale === "common" && canShareScale ? "common" : "own";

  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : current.length >= MAX_SELECTED ? current : [...current, id]));

  const shown = series.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()) || selected.includes(s.markerId));
  const categories = [...new Set(shown.map((s) => s.category || "Other"))];

  // Chart geometry.
  const times = chosen.flatMap((s) => s.points.map((p) => new Date(`${p.date}T00:00:00Z`).getTime()));
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (date: string) => (t1 === t0 ? PAD.left + plotW / 2 : PAD.left + ((new Date(`${date}T00:00:00Z`).getTime() - t0) / (t1 - t0)) * plotW);
  const all = chosen.flatMap((s) => s.points.map((p) => p.value));
  const gMin = Math.min(...all);
  const gMax = Math.max(...all);
  const gSpan = gMax - gMin || Math.abs(gMax) || 1;
  const y = (s: CompareSeries, v: number) => {
    if (mode === "common") return PAD.top + ((gMax + gSpan * 0.1 - v) / (gSpan * 1.2)) * plotH;
    const vs = s.points.map((p) => p.value);
    const lo = Math.min(...vs);
    const hi = Math.max(...vs);
    const frac = hi === lo ? 0.5 : (v - lo) / (hi - lo);
    return PAD.top + (1 - (0.05 + frac * 0.9)) * plotH;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="flex min-w-56 flex-col gap-1.5">
            <span className="type-small text-content-muted">Find a marker</span>
            <Input type="text" inputMode="search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="White cells, cholesterol, weight" />
          </label>
          <p className="type-small text-content-muted" aria-live="polite">
            {chosen.length === 0 ? "Choose up to six markers." : `${chosen.length} of ${MAX_SELECTED} chosen.`}
          </p>
        </div>
        <div className="flex max-h-64 flex-col gap-3 overflow-y-auto border border-surface-border bg-surface-raised p-4">
          {shown.length === 0 ? <p className="type-small text-content-muted">No marker matches.</p> : null}
          {categories.map((category) => (
            <fieldset key={category} className="flex flex-col gap-1.5">
              <legend className="type-eyebrow mb-1 text-content-muted">{category}</legend>
              <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {shown
                  .filter((s) => (s.category || "Other") === category)
                  .map((s) => {
                    const isOn = selected.includes(s.markerId);
                    return (
                      <label key={s.markerId} className={cn("type-body flex items-center gap-2", !isOn && selected.length >= MAX_SELECTED && "text-content-muted")}>
                        <input type="checkbox" checked={isOn} disabled={!isOn && selected.length >= MAX_SELECTED} onChange={() => toggle(s.markerId)} className="size-4 accent-secondary" />
                        {s.name}
                        <span className="type-small text-content-muted">({s.points.length})</span>
                      </label>
                    );
                  })}
              </div>
            </fieldset>
          ))}
        </div>
      </div>

      {chosen.length === 0 ? null : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2" role="group" aria-label="Scale">
              <Button type="button" size="sm" variant={mode === "own" ? "primary" : "outline"} onClick={() => setScale("own")} aria-pressed={mode === "own"}>
                Each on its own scale
              </Button>
              <Button type="button" size="sm" variant={mode === "common" ? "primary" : "outline"} onClick={() => setScale("common")} disabled={!canShareScale} aria-pressed={mode === "common"}>
                One scale
              </Button>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>
              Clear
            </Button>
          </div>
          {!canShareScale && chosen.length > 1 ? <p className="type-small text-content-muted">One scale is for markers measured in the same unit. These differ, so each line has its own scale from its lowest to its highest value.</p> : null}

          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${chosen.map((s) => s.name).join(", ")} over time. The values are listed in the table below.`} className="block h-auto w-full">
            <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} className="stroke-surface-border" />
            <line x1={PAD.left} y1={H - PAD.bottom} x2={W - PAD.right} y2={H - PAD.bottom} className="stroke-surface-border" />
            {mode === "common" ? (
              <>
                <text x={PAD.left - 8} y={PAD.top + 8} textAnchor="end" className="type-small fill-content-muted">
                  {label(gMax)}
                </text>
                <text x={PAD.left - 8} y={H - PAD.bottom} textAnchor="end" className="type-small fill-content-muted">
                  {label(gMin)}
                </text>
              </>
            ) : (
              <>
                <text x={PAD.left - 8} y={PAD.top + 8} textAnchor="end" className="type-small fill-content-muted">
                  highest
                </text>
                <text x={PAD.left - 8} y={H - PAD.bottom} textAnchor="end" className="type-small fill-content-muted">
                  lowest
                </text>
              </>
            )}
            <text x={PAD.left} y={H - 10} textAnchor="start" className="type-small fill-content-muted">
              {formatDate(new Date(t0).toISOString().slice(0, 10))}
            </text>
            <text x={W - PAD.right} y={H - 10} textAnchor="end" className="type-small fill-content-muted">
              {formatDate(new Date(t1).toISOString().slice(0, 10))}
            </text>
            {chosen.map((s, i) => {
              const line = LINES[i % LINES.length]!;
              const d = s.points.map((p, j) => `${j ? "L" : "M"}${x(p.date).toFixed(1)} ${y(s, p.value).toFixed(1)}`).join(" ");
              return (
                <g key={s.markerId}>
                  {s.points.length > 1 ? <path d={d} fill="none" strokeWidth={2} strokeDasharray={line.dash} className={line.stroke} /> : null}
                  {s.points.map((p) => (
                    <circle key={p.date} cx={x(p.date)} cy={y(s, p.value)} r={4} className={line.fill}>
                      <title>{`${s.name}: ${label(p.value)}${s.unit ? ` ${s.unit}` : ""}, ${formatDate(p.date)}`}</title>
                    </circle>
                  ))}
                </g>
              );
            })}
          </svg>

          <ul className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Key">
            {chosen.map((s, i) => {
              const line = LINES[i % LINES.length]!;
              const latest = s.points[s.points.length - 1]!;
              return (
                <li key={s.markerId} className="type-small flex items-center gap-2">
                  <svg width="28" height="10" aria-hidden>
                    <line x1="0" y1="5" x2="28" y2="5" strokeWidth={2} strokeDasharray={line.dash} className={line.stroke} />
                  </svg>
                  {s.name}
                  <span className="text-content-muted">
                    latest {label(latest.value)}
                    {s.unit ? ` ${s.unit}` : ""}, {formatDate(latest.date)}
                  </span>
                </li>
              );
            })}
          </ul>

          <details>
            <summary className="type-small cursor-pointer text-content-muted">Show the values</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="type-small w-full border-collapse">
                <thead>
                  <tr className="border-b border-surface-border text-left">
                    <th className="py-2 pr-4 font-medium">Marker</th>
                    <th className="py-2 pr-4 font-medium">Date</th>
                    <th className="py-2 font-medium">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {chosen.flatMap((s) =>
                    s.points.map((p) => (
                      <tr key={`${s.markerId}-${p.date}`} className="border-b border-surface-border">
                        <td className="py-1.5 pr-4">{s.name}</td>
                        <td className="py-1.5 pr-4 tabular-nums">{formatDate(p.date)}</td>
                        <td className="py-1.5 tabular-nums">
                          {label(p.value)}
                          {s.unit ? ` ${s.unit}` : ""}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
