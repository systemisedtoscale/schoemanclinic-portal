"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { REVIEW_KIND_LABELS, type ReviewKind } from "@/lib/ai/review-kinds";
import { markReviewItem, reviewRecord } from "@/lib/ai/review";

type Item = { kind: ReviewKind; title: string; detail: string; sources: { id: string; label: string; href: string }[] };
type Review = { id: string; createdAt: string; requestedBy: string | null; items: Item[]; mine: Record<number, "useful" | "not_relevant"> };

const when = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }).format(new Date(value));

function Verdict({ reviewId, itemNo, initial }: { reviewId: string; itemNo: number; initial?: "useful" | "not_relevant" }) {
  const [verdict, setVerdict] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const mark = (next: "useful" | "not_relevant") =>
    start(async () => {
      setError(null);
      const result = await markReviewItem({ reviewId, itemNo, verdict: next });
      if (result.error) setError(result.error);
      else setVerdict(next);
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant={verdict === "useful" ? "primary" : "outline"} aria-pressed={verdict === "useful"} disabled={pending} onClick={() => mark("useful")}>
        <Check aria-hidden />
        Useful
      </Button>
      <Button size="sm" variant={verdict === "not_relevant" ? "primary" : "outline"} aria-pressed={verdict === "not_relevant"} disabled={pending} onClick={() => mark("not_relevant")}>
        <X aria-hidden />
        Not relevant
      </Button>
      {error ? (
        <span role="alert" className="type-small text-status-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Claude's review of the whole record for a doctor: points worth a closer look, each with its
 * sources, and the doctor's verdict on each. Shown only to doctors.
 */
export function RecordReview({ patientId, review, assistantOn, compact = false }: { patientId: string; review: Review | null; assistantOn: boolean; compact?: boolean }) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const run = () =>
    start(async () => {
      setError(null);
      const result = await reviewRecord(patientId);
      if (result.error) setError(result.error);
      else router.refresh();
    });
  const items = review ? (compact ? review.items.slice(0, 3) : review.items) : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-small max-w-[62ch] text-content-muted">
          {!assistantOn
            ? "Switches on once the clinic's Anthropic account is set up. Claude will then read the whole record, every result over the years included, and list what is worth a closer look."
            : review
              ? `${review.requestedBy ? `Reviewed ${when(review.createdAt)} by ${review.requestedBy}` : `Found overnight on ${when(review.createdAt)}, after new results or notes arrived`}. Suggestions from Claude, with their sources: the clinical decision is yours.`
              : "Claude reads the whole record, every result over the years included, and lists what is worth a closer look, with its sources. The clinical decision is yours."}
        </p>
        {assistantOn ? (
          <Button size="sm" variant={review ? "outline" : "primary"} loading={pending} onClick={run}>
            <Sparkles aria-hidden />
            {review ? "Review again" : "Review this record"}
          </Button>
        ) : null}
      </div>
      <div aria-live="polite">
        {pending ? <p className="type-small text-content-muted">Reading the whole record. This can take up to a minute…</p> : null}
        {error ? (
          <p role="alert" className="type-small text-status-danger">
            {error}
          </p>
        ) : null}
      </div>
      {review && review.items.length === 0 ? <p className="type-small text-content-muted">Nothing stood out in the last review.</p> : null}
      {items.length > 0 ? (
        <ol className="flex flex-col gap-3">
          {items.map((item, i) => (
            <li key={i} className="flex flex-col gap-2 rounded-card border border-surface-border bg-surface-raised p-4">
              <div className="type-eyebrow text-content-muted">{REVIEW_KIND_LABELS[item.kind]}</div>
              <h3 className="type-card-title text-content">{item.title}</h3>
              <p className="type-body whitespace-pre-wrap text-content">{item.detail}</p>
              {item.sources.length ? (
                <ul className="type-small flex flex-wrap gap-x-4 gap-y-0.5">
                  {item.sources.map((s) => (
                    <li key={s.id}>
                      [{s.id}] <Link href={s.href}>{s.label}</Link>
                    </li>
                  ))}
                </ul>
              ) : null}
              {!compact && review ? <Verdict reviewId={review.id} itemNo={i} initial={review.mine[i]} /> : null}
            </li>
          ))}
        </ol>
      ) : null}
      {compact && review && review.items.length > 3 ? (
        <p className="type-small">
          <Link href={`/clinic/patients/${patientId}/trends#review`}>See all {review.items.length} points</Link>
        </p>
      ) : null}
    </div>
  );
}
