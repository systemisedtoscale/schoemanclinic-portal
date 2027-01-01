import { placeKindFor } from "@/lib/booking/formats";
import { computeSlots, minutes, type ClinicianTime, type Slot } from "@/lib/booking/slots";
import { isoWeekday, londonParts } from "@/lib/calendar/time";
import type { WaitingEntry } from "@/lib/data/admin-lists";

/** Who an entry can be seen by: the clinician named, or any doctor. */
export function suitsClinician(entry: WaitingEntry, staffId: string, doctorIds: ReadonlySet<string>): boolean {
  return entry.clinicianId ? entry.clinicianId === staffId : doctorIds.has(staffId);
}

/** Earlier or later than the booking they have now. With no live booking, any time suits. */
export function suitsDirection(entry: WaitingEntry, startsAt: string): boolean {
  if (entry.wants === "any" || !entry.hasLiveBooking || !entry.currentStartsAt) return true;
  const gap = Date.parse(startsAt) - Date.parse(entry.currentStartsAt);
  return entry.wants === "earlier" ? gap < 0 : gap > 0;
}

/** Only hours at a place that suits how they want to be seen, or with no place set, as when booking. */
function hoursFor(entry: WaitingEntry, time: ClinicianTime, placeKinds: ReadonlyMap<string, string>): ClinicianTime["hours"] {
  const format = entry.format ?? entry.currentFormat;
  if (!format) return time.hours;
  return time.hours.filter((h) => h.location_id === null || placeKinds.get(h.location_id) === placeKindFor(format));
}

/** Is there room in the clinician's day for this many minutes from that moment? */
export function isFree(time: ClinicianTime, startsAt: string, durationMin: number): boolean {
  const start = Date.parse(startsAt);
  const end = start + durationMin * 60_000;
  const { day, time: clock } = londonParts(startsAt);
  if (!clock || start <= Date.now()) return false;
  const from = minutes(clock);
  const inHours = time.hours.some((h) => h.weekday === isoWeekday(day) && minutes(h.start_time) <= from && minutes(h.end_time) >= from + durationMin);
  return inHours && !time.blocked.some(([s, e]) => s < end && e > start);
}

export type FreedTime = { staffId: string; startsAt: string; durationMin: number; patientId: string };

/** Everyone waiting whom a freed time suits, in the order of the list: most urgent first, then longest waiting. */
export function whoSuits(
  entries: readonly WaitingEntry[],
  freed: FreedTime,
  time: ClinicianTime,
  doctorIds: ReadonlySet<string>,
  placeKinds: ReadonlyMap<string, string>,
): WaitingEntry[] {
  return entries.filter(
    (entry) =>
      // Not the person who has just left it, nor someone who has already said no to it.
      entry.patientId !== freed.patientId &&
      !(entry.response === "declined" && entry.offeredStartsAt && Date.parse(entry.offeredStartsAt) === Date.parse(freed.startsAt)) &&
      suitsClinician(entry, freed.staffId, doctorIds) &&
      suitsDirection(entry, freed.startsAt) &&
      isFree({ ...time, hours: hoursFor(entry, time, placeKinds) }, freed.startsAt, entry.durationMin ?? freed.durationMin),
  );
}

export type OpenTime = { staffId: string; startsAt: string };
/** Free times already worked out for this page, so people who want the same thing share one calculation. */
export type SlotCache = Map<string, Slot[]>;

/** The first few free times that suit one entry, across the clinicians it can be seen by. */
export function firstFreeTimes(
  entry: WaitingEntry,
  times: ReadonlyMap<string, ClinicianTime>,
  doctorIds: ReadonlySet<string>,
  placeKinds: ReadonlyMap<string, string>,
  fromDay: string,
  days: number,
  cache: SlotCache,
  count = 3,
): OpenTime[] {
  const found: OpenTime[] = [];
  for (const [staffId, time] of times) {
    if (!suitsClinician(entry, staffId, doctorIds)) continue;
    const format = entry.format ?? entry.currentFormat;
    const durationMin = entry.durationMin ?? 30;
    const key = [staffId, durationMin, format ? placeKindFor(format) : ""].join("|");
    let slots = cache.get(key);
    if (!slots) {
      slots = computeSlots({ hours: hoursFor(entry, time, placeKinds), blocked: time.blocked, durationMin, fromDay, days, earliest: Date.now() + 60 * 60_000 }).flatMap((d) => d.slots);
      cache.set(key, slots);
    }
    const free = slots.filter((s) => suitsDirection(entry, s.startsAt));
    // One a day at most, so the choice is not three times in the same morning.
    const seen = new Set<string>();
    for (const slot of free) {
      const day = slot.startsAt.slice(0, 10);
      if (seen.has(day)) continue;
      seen.add(day);
      found.push({ staffId, startsAt: slot.startsAt });
      if (seen.size === count) break;
    }
  }
  return found.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).slice(0, count);
}
