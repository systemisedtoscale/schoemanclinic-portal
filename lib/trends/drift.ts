import type { TrendPoint } from "@/lib/data/results";

/**
 * Plain rules that spot the trends a busy doctor can miss: a value moving steadily over years while
 * every single result is still "normal", one close to the edge of its range, or one out of range
 * more than once. No AI: the same results always give the same flags, and each says why in words.
 */

export type DriftFlag = {
  kind: "out_now" | "repeated" | "drifting" | "near_edge";
  text: string;
};

export type Direction = "rising" | "falling" | "steady" | null;

const YEAR_MS = 365.25 * 86_400_000;
const OUT = new Set(["low", "high", "critical"]);

const monthYear = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** The straight line that best fits the values over time: change per year. */
function slopePerYear(points: TrendPoint[]): number {
  const t = points.map((p) => new Date(`${p.date}T00:00:00Z`).getTime() / YEAR_MS);
  const n = points.length;
  const mt = t.reduce((a, b) => a + b, 0) / n;
  const mv = points.reduce((a, p) => a + p.value, 0) / n;
  let num = 0;
  let den = 0;
  points.forEach((p, i) => {
    num += (t[i]! - mt) * (p.value - mv);
    den += (t[i]! - mt) ** 2;
  });
  return den === 0 ? 0 : num / den;
}

export function analyseTrend(
  points: TrendPoint[],
  refLow: number | null,
  refHigh: number | null,
): { direction: Direction; flags: DriftFlag[] } {
  const flags: DriftFlag[] = [];
  if (points.length === 0) return { direction: null, flags };
  const latest = points[points.length - 1]!;
  const width = refLow !== null && refHigh !== null && refHigh > refLow ? refHigh - refLow : null;

  if (latest.flag && OUT.has(latest.flag)) {
    flags.push({ kind: "out_now", text: latest.flag === "low" ? "Below the range now" : latest.flag === "high" ? "Above the range now" : "Critical at the last test" });
  }

  const outCount = points.filter((p) => p.flag && OUT.has(p.flag)).length;
  const borderline = points.filter((p) => p.flag === "borderline").length;
  if (outCount >= 2) flags.push({ kind: "repeated", text: `Out of range ${outCount} times since ${monthYear(points[0]!.date)}` });
  else if (borderline >= 2) flags.push({ kind: "repeated", text: `Borderline ${borderline} times` });

  let direction: Direction = null;
  if (points.length >= 2) {
    const first = new Date(`${points[0]!.date}T00:00:00Z`).getTime();
    const years = (new Date(`${latest.date}T00:00:00Z`).getTime() - first) / YEAR_MS;
    const slope = slopePerYear(points);
    const change = slope * years;
    const mean = Math.abs(points.reduce((a, p) => a + p.value, 0) / points.length);
    // Against the range and against the usual value: a wide range (ferritin 30 to 400) would
    // otherwise hide a fall from 110 to 40.
    const ofRange = width ? Math.abs(change) / width : 0;
    const ofValue = mean > 0 ? Math.abs(change) / mean : 0;
    direction = ofRange < 0.1 && ofValue < 0.1 ? "steady" : slope > 0 ? "rising" : "falling";

    // Drifting: three or more results, a change of a quarter of the range or 30% of the usual
    // value, and most steps going the same way.
    if (points.length >= 3 && direction !== "steady") {
      const steps = points.slice(1).map((p, i) => Math.sign(p.value - points[i]!.value));
      const along = steps.filter((s) => s === Math.sign(slope)).length / steps.length;
      // Only a drift heading somewhere that matters: further out of range, or towards a real limit.
      // A value coming back into range, or falling towards a lower limit of zero (ALT 0 to 41), or
      // moving the free way of a one-sided range (hs-CRP under 3, falling), is not flagged.
      const limit = slope < 0 ? refLow : refHigh;
      const hasRange = refLow !== null || refHigh !== null;
      const above = refHigh !== null && latest.value > refHigh;
      const below = refLow !== null && latest.value < refLow;
      const inRange = !above && !below;
      const worsening = above ? slope > 0 : below ? slope < 0 : !hasRange || (limit !== null && !(slope < 0 && limit === 0));
      if (along >= 0.66 && (ofRange >= 0.25 || ofValue >= 0.3) && worsening) {
        let text = `${direction === "rising" ? "Rising" : "Falling"} over ${points.length} results since ${monthYear(points[0]!.date)}`;
        if (limit !== null && inRange && slope !== 0) {
          const yearsLeft = (limit - latest.value) / slope;
          if (yearsLeft > 0 && yearsLeft <= 3) {
            const months = Math.max(1, Math.round(yearsLeft * 12));
            text += `; at this rate it leaves the range in about ${months} ${months === 1 ? "month" : "months"}`;
          }
        }
        flags.push({ kind: "drifting", text });
      }
    }
  }

  if (width !== null && refLow !== null && refHigh !== null && latest.value >= refLow && latest.value <= refHigh) {
    if (refLow > 0 && latest.value - refLow <= width * 0.1) flags.push({ kind: "near_edge", text: "In range, close to the lower limit" });
    else if (refHigh - latest.value <= width * 0.1) flags.push({ kind: "near_edge", text: "In range, close to the upper limit" });
  }

  return { direction, flags };
}
