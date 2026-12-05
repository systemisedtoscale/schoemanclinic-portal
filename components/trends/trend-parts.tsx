import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Clock, Repeat, TriangleAlert, TrendingUp, type LucideIcon } from "lucide-react";

import { Sparkline } from "@/components/ui/sparkline";
import { StatusPill } from "@/components/ui/status-pill";
import type { ClinicMarkerTrend } from "@/lib/data/trends";
import { formatDate, formatRange } from "@/lib/format";
import type { DriftFlag } from "@/lib/trends/drift";
import { cn } from "@/lib/utils";

const FLAG_LOOK: Record<DriftFlag["kind"], { tone: "danger" | "warning" | "info"; icon: LucideIcon; label: string }> = {
  out_now: { tone: "danger", icon: TriangleAlert, label: "Out of range" },
  drifting: { tone: "warning", icon: TrendingUp, label: "Drifting" },
  repeated: { tone: "warning", icon: Repeat, label: "Repeated" },
  near_edge: { tone: "info", icon: Clock, label: "Near the edge" },
};

const DIRECTION = {
  rising: { icon: ArrowUpRight, label: "Rising" },
  falling: { icon: ArrowDownRight, label: "Falling" },
  steady: { icon: ArrowRight, label: "Steady" },
} as const;

/** The pills and words for a marker's flags: colour, icon and word together, and the reason. */
export function TrendFlags({ trend }: { trend: ClinicMarkerTrend }) {
  if (trend.flags.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {trend.flags.map((flag) => {
        const look = FLAG_LOOK[flag.kind];
        return (
          <li key={flag.kind} className="flex flex-wrap items-center gap-2">
            <StatusPill tone={look.tone} icon={look.icon} label={look.label} />
            <span className="type-small text-content-muted">{flag.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

function tone(trend: ClinicMarkerTrend): "default" | "warning" | "danger" {
  if (trend.flags.some((f) => f.kind === "out_now")) return "danger";
  if (trend.flags.length > 0) return "warning";
  return "default";
}

/** One marker on one line: its shape over the years, the latest value, which way it is going and why it is flagged. */
export function TrendRow({ trend, href }: { trend: ClinicMarkerTrend; href: string }) {
  const latest = trend.points[trend.points.length - 1];
  const first = trend.points[0];
  const dir = trend.direction ? DIRECTION[trend.direction] : null;
  const latestText = trend.textValues[0];
  return (
    <li className="grid grid-cols-1 gap-3 py-3 sm:grid-cols-[minmax(10rem,14rem)_6rem_minmax(9rem,12rem)_1fr] sm:items-center">
      <div>
        <Link href={href}>
          {trend.name}
        </Link>
        <div className="type-small text-content-muted">
          {trend.points.length > 0
            ? `${trend.points.length} ${trend.points.length === 1 ? "result" : "results"}${first && latest && first.date !== latest.date ? `, ${first.date.slice(0, 4)} to ${latest.date.slice(0, 4)}` : ""}`
            : "Text results only"}
          {trend.otherUnits.length > 0 ? `; ${trend.otherUnits.length} in another unit, left out` : ""}
        </div>
      </div>
      <div>{trend.points.length > 1 ? <Sparkline values={trend.points.map((p) => p.value)} tone={tone(trend)} /> : null}</div>
      <div className="type-small">
        {latest ? (
          <>
            <span className={cn("type-body tabular-nums", tone(trend) === "danger" && "text-status-danger")}>
              {latest.value} {trend.unit ?? ""}
            </span>
            <div className="flex items-center gap-1 text-content-muted">
              {dir ? <dir.icon className="size-3.5" aria-hidden /> : null}
              {dir ? `${dir.label}, ` : ""}
              {formatDate(latest.date)}
            </div>
            {trend.refLow !== null || trend.refHigh !== null ? <div className="text-content-muted">Range {formatRange(trend.refLow, trend.refHigh)}</div> : null}
          </>
        ) : latestText ? (
          <span>
            {latestText.value}, {formatDate(latestText.date)}
          </span>
        ) : null}
      </div>
      <TrendFlags trend={trend} />
    </li>
  );
}
