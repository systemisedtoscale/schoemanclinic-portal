"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Clock, Repeat, Sparkles, Stethoscope, TrendingUp, TriangleAlert, X, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { setFlagStatus } from "@/lib/flags/actions";
import { formatDate } from "@/lib/format";

type Status = "new" | "seen" | "acting" | "not_relevant";

export type FlagView = {
  id: string;
  patientId: string;
  markerId: string | null;
  rule: string;
  text: string;
  status: Status;
  statusBy: string | null;
  statusAt: string | null;
  firstSeenAt: string;
};

const STATUS_WORDS: Record<Status, string> = { new: "New", seen: "Seen", acting: "Acting on it", not_relevant: "Not relevant" };

/** The kind of flag, as on the trends page: colour, icon and word together. */
const KIND: Record<string, { tone: "danger" | "warning" | "info"; icon: LucideIcon; label: string }> = {
  out_now: { tone: "danger", icon: TriangleAlert, label: "Out of range" },
  drifting: { tone: "warning", icon: TrendingUp, label: "Drifting" },
  repeated: { tone: "warning", icon: Repeat, label: "Repeated" },
  near_edge: { tone: "info", icon: Clock, label: "Near the edge" },
  review: { tone: "info", icon: Sparkles, label: "Claude's review" },
};

function FlagItem({ flag, canMark }: { flag: FlagView; canMark: boolean }) {
  const [status, setStatus] = React.useState(flag.status);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const mark = (next: Status) =>
    start(async () => {
      setError(null);
      const result = await setFlagStatus(flag.id, next);
      if (result.error) setError(result.error);
      else setStatus(next);
    });
  const kind = KIND[flag.rule] ?? KIND.near_edge!;
  const href =
    flag.rule === "review"
      ? `/clinic/patients/${flag.patientId}/trends#review`
      : flag.markerId
        ? `/clinic/patients/${flag.patientId}/trends/${flag.markerId}`
        : `/clinic/patients/${flag.patientId}/trends`;
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={kind.tone} icon={kind.icon} label={kind.label} />
          <span className="type-small text-content-muted">
            {status === "new" ? <strong className="text-content">New</strong> : STATUS_WORDS[status]}
            {status !== "new" && flag.statusBy && status === flag.status ? ` (${flag.statusBy})` : ""} · spotted {formatDate(flag.firstSeenAt)}
          </span>
        </div>
        <Link href={href}>{flag.text}</Link>
        <span role="alert" className="type-small text-status-danger">
          {error}
        </span>
      </div>
      {canMark ? (
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button size="sm" variant={status === "seen" ? "primary" : "outline"} aria-pressed={status === "seen"} disabled={pending} onClick={() => mark("seen")}>
            <Check aria-hidden />
            Seen
          </Button>
          <Button size="sm" variant={status === "acting" ? "primary" : "outline"} aria-pressed={status === "acting"} disabled={pending} onClick={() => mark("acting")}>
            <Stethoscope aria-hidden />
            Acting on it
          </Button>
          <Button size="sm" variant={status === "not_relevant" ? "primary" : "outline"} aria-pressed={status === "not_relevant"} disabled={pending} onClick={() => mark("not_relevant")}>
            <X aria-hidden />
            Not relevant
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** Flags Clinic Hub spotted overnight, each with what was spotted and when; clinicians mark them. */
export function FlagList({ flags, canMark }: { flags: FlagView[]; canMark: boolean }) {
  return (
    <ul className="flex flex-col divide-y divide-surface-border">
      {flags.map((f) => (
        <FlagItem key={f.id} flag={f} canMark={canMark} />
      ))}
    </ul>
  );
}
