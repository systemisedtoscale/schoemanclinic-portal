import { londonDate } from "@/lib/format";

/**
 * Whether a doctor sees the patient before a supply runs out. Only a visit with a doctor counts, since
 * only a doctor can renew or bridge a prescription: a nurse's or coach's visit, or one whose clinician
 * is not known, leaves the gap for the team to see.
 */
export type Visit = { startsAt: string; role: string | null };

/** The earliest visit with a doctor, from visits that are still to come. Null when there is none. */
export function firstDoctorVisit(visits: readonly Visit[]): string | null {
  return visits.filter((v) => v.role === "doctor").map((v) => v.startsAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
}

/** True when that visit is on or before the day the supply runs out, both as London dates. */
export function isCoveredByVisit(runOut: string, doctorVisitAt: string | null): boolean {
  return doctorVisitAt !== null && londonDate(new Date(doctorVisitAt)) <= runOut;
}
