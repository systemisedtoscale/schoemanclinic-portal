"use client";

import * as React from "react";
import Link from "next/link";

import { MoveDialog, type PendingMove } from "@/components/diary/move-dialog";

import { addDays, dayHeading, isoWeekday, londonParts } from "@/lib/calendar/time";
import type { DiaryClinician, DiaryEntry, DiaryHours, GoogleBusy } from "@/lib/data/diary";
import { cn } from "@/lib/utils";

/** One colour per clinician, from the design tokens, so their bookings read at a glance. */
const SWATCHES = ["border-l-secondary", "border-l-status-info", "border-l-status-success", "border-l-status-warning", "border-l-primary", "border-l-content-muted"] as const;
export function swatchFor(staffId: string | null, clinicians: DiaryClinician[]): string {
  const index = clinicians.findIndex((c) => c.staffId === staffId);
  return index < 0 ? "border-l-surface-border" : SWATCHES[index % SWATCHES.length]!;
}

/** What a booking says to a screen reader and in its tooltip: everything the block may cut off. */
function describe(entry: DiaryEntry, clinicians: DiaryClinician[], withDay = false): string {
  const clinician = clinicians.find((c) => c.staffId === entry.clinicianId)?.name ?? "no clinician";
  const { day, time } = londonParts(entry.startsAt);
  return [
    `${withDay ? `${dayHeading(day)}, ` : ""}${time}`,
    entry.patientName,
    entry.type,
    `with ${clinician}`,
    entry.status === "no_show" ? "did not attend" : null,
    entry.newPatient ? "new patient, booked online" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** A row of the legend: each clinician's colour and name. */
export function DiaryLegend({ clinicians }: { clinicians: DiaryClinician[] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Clinicians">
      {clinicians.map((c) => (
        <li key={c.staffId} className={cn("type-small border-l-4 pl-2", swatchFor(c.staffId, clinicians))}>
          {c.name}
        </li>
      ))}
    </ul>
  );
}

const HOUR_REM = 4;

function minutesOfDay(iso: string): number {
  const time = londonParts(iso).time ?? "00:00";
  const [h, m] = time.split(":").map(Number);
  return h! * 60 + m!;
}

/** The hours to draw: 07:00 to 20:00, widened to fit any booking outside them. */
function hourRange(entries: DiaryEntry[], hours: { startMin: number; endMin: number }[] = []): [number, number] {
  let first = 7;
  let last = 20;
  for (const h of hours) {
    first = Math.min(first, Math.floor(h.startMin / 60));
    last = Math.max(last, Math.ceil(h.endMin / 60));
  }
  for (const e of entries) {
    first = Math.min(first, Math.floor(minutesOfDay(e.startsAt) / 60));
    last = Math.max(last, Math.ceil((minutesOfDay(e.startsAt) + e.durationMin) / 60));
  }
  return [Math.max(0, first), Math.min(24, last)];
}

function entryHref(entry: DiaryEntry): string {
  return `/clinic/diary/${entry.id}?date=${londonParts(entry.startsAt).day}`;
}

/**
 * Bookings that overlap share the column side by side: each gets a lane, and every booking in a run
 * of overlaps is as wide as the widest run needs.
 */
function lanes(entries: DiaryEntry[]): Map<string, { lane: number; of: number }> {
  const sorted = [...entries].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const out = new Map<string, { lane: number; of: number }>();
  let group: { id: string; lane: number }[] = [];
  let laneEnds: number[] = [];
  let groupEnd = 0;
  const close = () => {
    const of = Math.max(1, laneEnds.length);
    for (const g of group) out.set(g.id, { lane: g.lane, of });
    group = [];
    laneEnds = [];
  };
  for (const e of sorted) {
    const start = Date.parse(e.startsAt);
    const end = Date.parse(e.endsAt);
    if (group.length && start >= groupEnd) close();
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else laneEnds[lane] = end;
    group.push({ id: e.id, lane });
    groupEnd = Math.max(groupEnd, end);
  }
  close();
  return out;
}

type TouchDrop = (entryId: string, target: DropTarget, minute: number) => void;

/** The drop column under a point: its day, clinician and hours, read from its data attributes. */
function dropAt(x: number, y: number): { target: DropTarget; minute: number } | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-day]");
  if (!el) return null;
  const first = Number(el.dataset.firstHour);
  const last = Number(el.dataset.lastHour);
  const box = el.getBoundingClientRect();
  const minute = first * 60 + ((y - box.top) / box.height) * (last - first) * 60;
  return {
    target: { day: el.dataset.dropDay!, staffId: el.dataset.dropStaff || null },
    minute: Math.max(0, Math.min(24 * 60 - 15, Math.round(minute / 15) * 15)),
  };
}

/**
 * Dragging a booking on a touch screen: press and hold for half a second to pick it up, move the
 * finger to the new time, let go. A quick tap still opens the booking, and a swipe still scrolls.
 */
function useTouchDrag(entryId: string, enabled: boolean, onDrop: TouchDrop | undefined) {
  const ref = React.useRef<HTMLAnchorElement>(null);
  const [ghost, setGhost] = React.useState<{ x: number; y: number; label: string } | null>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || !onDrop) return;
    let timer: number | undefined;
    let start: { x: number; y: number } | null = null;
    let dragging = false;
    const describeDrop = (x: number, y: number) => {
      const at = dropAt(x, y);
      if (!at) return "Move over the diary";
      const h = String(Math.floor(at.minute / 60)).padStart(2, "0");
      const m = String(at.minute % 60).padStart(2, "0");
      return `${dayHeading(at.target.day).replace(/ [A-Za-z]+$/, "")}, ${h}:${m}`;
    };
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1) return;
      start = { x: t.clientX, y: t.clientY };
      timer = window.setTimeout(() => {
        dragging = true;
        navigator.vibrate?.(15);
        setGhost({ x: start!.x, y: start!.y, label: describeDrop(start!.x, start!.y) });
      }, 500);
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || !start) return;
      if (!dragging) {
        // Moving before the hold ends is a scroll: let it be.
        if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) window.clearTimeout(timer);
        return;
      }
      e.preventDefault();
      setGhost({ x: t.clientX, y: t.clientY, label: describeDrop(t.clientX, t.clientY) });
    };
    const onEnd = (e: TouchEvent) => {
      window.clearTimeout(timer);
      if (dragging) {
        e.preventDefault();
        const t = e.changedTouches[0];
        const at = t ? dropAt(t.clientX, t.clientY) : null;
        if (at) onDrop(entryId, at.target, at.minute);
      }
      dragging = false;
      start = null;
      setGhost(null);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: false });
    el.addEventListener("touchcancel", onEnd);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [entryId, enabled, onDrop]);
  return { ref, ghost };
}

function Booking({
  entry,
  clinicians,
  firstHour,
  showClinician,
  lane,
  onTouchDrop,
}: {
  entry: DiaryEntry;
  clinicians: DiaryClinician[];
  firstHour: number;
  showClinician: boolean;
  lane: { lane: number; of: number };
  onTouchDrop?: TouchDrop;
}) {
  const movable = entry.canOpen && (entry.status === "booked" || entry.status === "confirmed");
  const { ref, ghost } = useTouchDrag(entry.id, movable, onTouchDrop);
  const top = ((minutesOfDay(entry.startsAt) - firstHour * 60) / 60) * HOUR_REM;
  const height = Math.max((entry.durationMin / 60) * HOUR_REM, 1.5);
  const clinician = clinicians.find((c) => c.staffId === entry.clinicianId);
  const time = londonParts(entry.startsAt).time;
  const short = height < 2.75;
  const label = describe(entry, clinicians, showClinician);
  return (
    <>
    <Link
      ref={ref}
      href={entryHref(entry)}
      aria-label={label}
      title={movable ? `${label}. Drag to move.` : label}
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", entry.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "absolute overflow-hidden border border-l-4 border-surface-border bg-surface-raised px-2 py-1 text-content no-underline hover:border-secondary-border",
        movable && "cursor-grab select-none touch-callout-none active:cursor-grabbing",
        ghost && "border-secondary-border bg-surface-selected",
        swatchFor(entry.clinicianId, clinicians),
        entry.status === "no_show" && "opacity-60",
      )}
      style={{ top: `${top}rem`, height: `${height}rem`, left: `calc(${(lane.lane / lane.of) * 100}% + 0.125rem)`, width: `calc(${100 / lane.of}% - 0.25rem)` }}
    >
      <span className="type-small block truncate font-medium">
        <span className="tabular-nums">{time}</span> {entry.patientName}
        {entry.status === "no_show" ? " · did not attend" : ""}
        {short ? <span className="font-normal text-content-muted"> · {entry.type}</span> : null}
      </span>
      <span className={cn("type-small block truncate text-content-muted", short && "sr-only")}>
        {entry.type}
        {showClinician && clinician ? ` · ${clinician.name}` : ""}
        {entry.newPatient ? " · new, booked online" : ""}
      </span>
    </Link>
    {ghost ? (
      <div
        aria-hidden
        className="type-small pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full border border-secondary-border bg-surface-raised px-3 py-1.5 text-content"
        style={{ left: ghost.x, top: ghost.y < 80 ? ghost.y + 64 : ghost.y - 12 }}
      >
        {entry.patientName} to {ghost.label}
      </div>
    ) : null}
    </>
  );
}

function HourLabels({ firstHour, lastHour }: { firstHour: number; lastHour: number }) {
  return (
    <div className="relative w-12 shrink-0" style={{ height: `${(lastHour - firstHour) * HOUR_REM}rem` }} aria-hidden>
      {Array.from({ length: lastHour - firstHour }, (_, i) => (
        <span key={i} className="type-small absolute right-2 -translate-y-1/2 text-content-muted tabular-nums" style={{ top: `${i * HOUR_REM}rem` }}>
          {i === 0 ? "" : `${String(firstHour + i).padStart(2, "0")}:00`}
        </span>
      ))}
    </div>
  );
}

const SNAP = 15;
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Working hours not taken by a booking, at least 15 minutes long. */
function freeWindows(hours: { startMin: number; endMin: number }[], entries: DiaryEntry[], busy: GoogleBusy[] = []): { from: number; to: number }[] {
  const taken = [
    ...entries.map((e) => [minutesOfDay(e.startsAt), minutesOfDay(e.startsAt) + e.durationMin] as const),
    // Busy in the clinician's Google Calendar (already limited to this column's day and clinician).
    ...busy.map((b) => [minutesOfDay(b.startsAt), londonParts(b.endsAt).day === londonParts(b.startsAt).day ? minutesOfDay(b.endsAt) : 24 * 60] as const),
  ].sort((a, b) => a[0] - b[0]);
  const out: { from: number; to: number }[] = [];
  for (const h of [...hours].sort((a, b) => a.startMin - b.startMin)) {
    let cursor = h.startMin;
    for (const [from, to] of taken) {
      if (to <= cursor || from >= h.endMin) continue;
      if (from > cursor) out.push({ from: cursor, to: Math.min(from, h.endMin) });
      cursor = Math.max(cursor, to);
    }
    if (cursor < h.endMin) out.push({ from: cursor, to: h.endMin });
  }
  return out.filter((w) => w.to - w.from >= SNAP);
}

type DropTarget = { staffId: string | null; day: string };

function Column({
  label,
  entries,
  clinicians,
  firstHour,
  lastHour,
  showClinician,
  hours = [],
  busy = [],
  target,
  onDropEntry,
}: {
  label: React.ReactNode;
  entries: DiaryEntry[];
  clinicians: DiaryClinician[];
  firstHour: number;
  lastHour: number;
  showClinician: boolean;
  hours?: { startMin: number; endMin: number }[];
  busy?: GoogleBusy[];
  target: DropTarget;
  onDropEntry: (entryId: string, target: DropTarget, minute: number) => void;
}) {
  const placed = lanes(entries);
  const [over, setOver] = React.useState(false);
  // Free time already gone is not offered: none on past days, and today's only from now.
  const now = londonParts(new Date().toISOString());
  const nowMin = now.time ? Number(now.time.slice(0, 2)) * 60 + Number(now.time.slice(3, 5)) : 0;
  const free = target.day < now.day ? [] : freeWindows(hours, entries, busy).flatMap((w) => (target.day > now.day ? [w] : w.to <= nowMin ? [] : [{ from: Math.max(w.from, Math.ceil(nowMin / SNAP) * SNAP), to: w.to }])).filter((w) => w.to - w.from >= SNAP);
  return (
    <div className="flex min-w-40 flex-1 flex-col">
      <div className="type-small sticky top-0 z-10 border-b border-surface-border bg-surface px-2 py-2 font-medium">{label}</div>
      <div
        className={cn("relative border-l border-surface-border", over && "bg-surface-selected")}
        data-drop-day={target.day}
        data-drop-staff={target.staffId ?? ""}
        data-first-hour={firstHour}
        data-last-hour={lastHour}
        style={{ height: `${(lastHour - firstHour) * HOUR_REM}rem` }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const id = e.dataTransfer.getData("text/plain");
          if (!id) return;
          const box = e.currentTarget.getBoundingClientRect();
          const minute = firstHour * 60 + ((e.clientY - box.top) / box.height) * (lastHour - firstHour) * 60;
          onDropEntry(id, target, Math.max(0, Math.min(24 * 60 - SNAP, Math.round(minute / SNAP) * SNAP)));
        }}
      >
        {Array.from({ length: lastHour - firstHour }, (_, i) => (
          <div key={i} className="absolute inset-x-0 border-t border-surface-border" style={{ top: `${i * HOUR_REM}rem` }} aria-hidden />
        ))}
        {free.map((w) => (
          <Link
            key={w.from}
            href={`/clinic/diary/book?${new URLSearchParams({ ...(target.staffId ? { staff: target.staffId } : {}), date: target.day, time: clock(w.from) })}`}
            title={`Free ${clock(w.from)} to ${clock(w.to)}: book a patient`}
            className="type-small absolute inset-x-1 flex items-start border border-dashed border-surface-border bg-surface-sunken px-2 py-0.5 text-content-muted no-underline hover:border-secondary-border hover:text-content"
            style={{ top: `${((w.from - firstHour * 60) / 60) * HOUR_REM}rem`, height: `${((w.to - w.from) / 60) * HOUR_REM}rem` }}
          >
            <span className="truncate">
              Free {clock(w.from)}–{clock(w.to)}
            </span>
          </Link>
        ))}
        <ol className="contents">
          {entries.map((entry) => (
            <li key={entry.id} className="contents">
              <Booking entry={entry} clinicians={clinicians} firstHour={firstHour} showClinician={showClinician} lane={placed.get(entry.id) ?? { lane: 0, of: 1 }} onTouchDrop={onDropEntry} />
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Keeps the booking being dropped and asks before moving it. */
function useMove(entries: DiaryEntry[], clinicians: DiaryClinician[]) {
  const [move, setMove] = React.useState<PendingMove | null>(null);
  const onDropEntry = (entryId: string, target: DropTarget, minute: number) => {
    const entry = entries.find((e) => e.id === entryId);
    const staffId = target.staffId ?? entry?.clinicianId ?? null;
    const staff = clinicians.find((c) => c.staffId === staffId);
    if (!entry || !staff) return;
    const time = clock(minute);
    if (londonParts(entry.startsAt).day === target.day && londonParts(entry.startsAt).time === time && entry.clinicianId === staffId) return;
    setMove({ appointmentId: entry.id, patientName: entry.patientName, staffId: staff.staffId, staffName: staff.name, day: target.day, time });
  };
  return { move, onDropEntry, dialog: <MoveDialog key={move ? `${move.appointmentId}-${move.day}-${move.time}` : "none"} move={move} onClose={() => setMove(null)} /> };
}

const busyFor = (busy: GoogleBusy[], staffId: string, day: string) => busy.filter((b) => b.staffId === staffId && londonParts(b.startsAt).day === day);
const hoursFor = (hours: DiaryHours[], staffId: string, day: string) => hours.filter((h) => h.staffId === staffId && h.weekday === isoWeekday(day));

/** One day: a column for each clinician, as in Semble, with their free time shown and bookings that can be dragged to move. */
export function DayView({ day, entries, clinicians, hours = [], busy = [] }: { day: string; entries: DiaryEntry[]; clinicians: DiaryClinician[]; hours?: DiaryHours[]; busy?: GoogleBusy[] }) {
  const [firstHour, lastHour] = hourRange(entries, clinicians.flatMap((c) => hoursFor(hours, c.staffId, day)));
  const { onDropEntry, dialog } = useMove(entries, clinicians);
  return (
    <>
      <p className="type-small text-content-muted">Drag a booking to another time or clinician to move it (on a touch screen, press and hold it first), or open it to move it from its page. Free time shows as a dashed box; choose it to book. It leaves out anything in the clinician&apos;s Google Calendar, when connected.</p>
      <div className="flex overflow-x-auto border border-surface-border bg-surface">
        <div className="flex flex-col">
          <div className="type-small border-b border-surface-border py-2" aria-hidden>
            &nbsp;
          </div>
          <HourLabels firstHour={firstHour} lastHour={lastHour} />
        </div>
        {clinicians.map((c) => (
          <Column
            key={c.staffId}
            label={<span className={cn("border-l-4 pl-2", swatchFor(c.staffId, clinicians))}>{c.name}</span>}
            entries={entries.filter((e) => e.clinicianId === c.staffId)}
            clinicians={clinicians}
            firstHour={firstHour}
            lastHour={lastHour}
            showClinician={false}
            hours={hoursFor(hours, c.staffId, day)}
            busy={busyFor(busy, c.staffId, day)}
            target={{ staffId: c.staffId, day }}
            onDropEntry={onDropEntry}
          />
        ))}
      </div>
      {dialog}
    </>
  );
}

/** A week: a column for each day, with every clinician shown or only the one chosen (then with their free time). */
export function WeekView({ monday, entries, clinicians, showClinician, hours = [], staffId = null, busy = [] }: { monday: string; entries: DiaryEntry[]; clinicians: DiaryClinician[]; showClinician: boolean; hours?: DiaryHours[]; staffId?: string | null; busy?: GoogleBusy[] }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const [firstHour, lastHour] = hourRange(entries, staffId ? days.flatMap((d) => hoursFor(hours, staffId, d)) : []);
  const { onDropEntry, dialog } = useMove(entries, clinicians);
  return (
    <>
      <p className="type-small text-content-muted">
        Drag a booking to another day or time to move it (on a touch screen, press and hold it first), or open it to move it from its page.{staffId ? " Free time shows as a dashed box; choose it to book. It leaves out anything in the clinician’s Google Calendar, when connected." : " Choose one clinician to see their free time."}
      </p>
      <div className="flex overflow-x-auto border border-surface-border bg-surface">
        <div className="flex flex-col">
          <div className="type-small border-b border-surface-border py-2" aria-hidden>
            &nbsp;
          </div>
          <HourLabels firstHour={firstHour} lastHour={lastHour} />
        </div>
        {days.map((day) => (
          <Column
            key={day}
            label={
              <Link href={`/clinic/diary?view=day&date=${day}`} className="text-content no-underline hover:underline">
                {dayHeading(day).replace(/ [A-Za-z]+$/, "")}
              </Link>
            }
            entries={entries.filter((e) => londonParts(e.startsAt).day === day)}
            clinicians={clinicians}
            firstHour={firstHour}
            lastHour={lastHour}
            showClinician={showClinician}
            hours={staffId ? hoursFor(hours, staffId, day) : []}
            busy={staffId ? busyFor(busy, staffId, day) : []}
            target={{ staffId, day }}
            onDropEntry={onDropEntry}
          />
        ))}
      </div>
      {dialog}
    </>
  );
}

export function MonthView({ month, entries, clinicians, today, query }: { month: string; entries: DiaryEntry[]; clinicians: DiaryClinician[]; today: string; query: string }) {
  const first = `${month}-01`;
  const start = addDays(first, -(isoWeekday(first) - 1));
  const weeks: string[][] = [];
  for (let day = start; weeks.length < 6; ) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(day, i));
    if (weeks.length > 3 && week[0]!.slice(0, 7) !== month) break;
    weeks.push(week);
    day = addDays(day, 7);
  }
  return (
    <div className="overflow-x-auto">
    <table className="w-full min-w-3xl table-fixed border-collapse border border-surface-border bg-surface">
      <thead>
        <tr>
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <th key={d} scope="col" className="type-eyebrow border-b border-surface-border px-2 py-2 text-left text-content-muted">
              {d}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((day) => {
              const list = entries.filter((e) => londonParts(e.startsAt).day === day);
              const inMonth = day.slice(0, 7) === month;
              return (
                <td key={day} className={cn("h-28 border border-surface-border p-1.5 align-top", !inMonth && "bg-surface-sunken")}>
                  <Link
                    href={`/clinic/diary?view=day&date=${day}${query}`}
                    aria-current={day === today ? "date" : undefined}
                    className={cn("type-small mb-1 inline-block px-1 tabular-nums no-underline", day === today ? "bg-primary font-medium text-primary-content" : "text-content-muted")}
                    aria-label={`${dayHeading(day)}: ${list.length} ${list.length === 1 ? "booking" : "bookings"}`}
                  >
                    {Number(day.slice(8))}
                  </Link>
                  <ul className="flex flex-col gap-0.5">
                    {list.slice(0, 3).map((e) => (
                      <li key={e.id}>
                        <Link
                          href={entryHref(e)}
                          aria-label={describe(e, clinicians, true)}
                          title={describe(e, clinicians, true)}
                          className={cn("type-small block truncate border-l-4 pl-1 text-content no-underline hover:underline", swatchFor(e.clinicianId, clinicians))}
                        >
                          <span className="tabular-nums">{londonParts(e.startsAt).time}</span> {e.patientName}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {list.length > 3 ? (
                    <Link href={`/clinic/diary?view=day&date=${day}${query}`} className="type-small text-content-muted">
                      and {list.length - 3} more
                    </Link>
                  ) : null}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}
