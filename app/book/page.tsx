import Link from "next/link";
import { Clock, MapPin, Phone, Video } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FORMAT_LABEL, SUBTYPE_LABEL, formatsLine, isFormat, isSubtype, placeKindFor } from "@/lib/booking/formats";
import { getOnlineClinicians, getOnlineLocations, getOnlineSlots, getOnlineTypes } from "@/lib/booking/online";
import { dayHeading, londonParts } from "@/lib/calendar/time";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * Public booking for new patients, in three steps on one page: the appointment, the clinician (or
 * any), then a free time. The details come on the next page.
 */
export default async function BookPage({ searchParams }: { searchParams: Promise<{ type?: string; staff?: string; format?: string; subtype?: string; place?: string }> }) {
  const query = await searchParams;
  // If the appointments cannot be loaded (the reason is in the server log), the page says so
  // plainly and points to the clinic, rather than showing an error.
  const loaded = await Promise.all([getOnlineTypes(), getOnlineClinicians(), getOnlineLocations()]).catch(() => null);
  if (!loaded) {
    return (
      <>
        <PageHeader eyebrow="Book an appointment" title="Online booking is not " accent="available just now" />
        <EmptyState>Please call or email the clinic to book.</EmptyState>
      </>
    );
  }
  const [types, clinicians, locations] = loaded;
  const type = types.find((t) => t.id === query.type) ?? (types.length === 1 ? types[0] : undefined);
  const staff = query.staff === "any" ? "any" : clinicians.find((c) => c.staffId === query.staff)?.staffId;
  const chosen = staff === "any" ? clinicians : clinicians.filter((c) => c.staffId === staff);
  // How it is held, what it is for and, in person, where: from the page address, checked against the type.
  const format = type ? (isFormat(query.format) && type.formats.includes(query.format) ? query.format : type.formats[0]) : undefined;
  const subtype = type && isSubtype(query.subtype) && type.subtypes.includes(query.subtype) ? query.subtype : undefined;
  const clinics = format === "in_person" ? locations.filter((l) => l.kind === placeKindFor(format)) : [];
  const place = format === "in_person" ? (clinics.find((l) => l.id === query.place) ?? (clinics.length === 1 ? clinics[0] : undefined)) : undefined;
  const choices = !!type && (type.formats.length > 1 || type.subtypes.length > 0 || clinics.length > 1);
  const ready = !!type && !!format && (type.subtypes.length === 0 || !!subtype) && (format !== "in_person" || clinics.length <= 1 || !!place);
  // A page address that keeps what has been chosen so far, with some of it changed.
  const to = (change: Record<string, string | undefined>, anchor: string) => {
    const next = new URLSearchParams();
    const all: Record<string, string | undefined> = { type: type?.id, format, subtype, place: place?.id, staff, ...change };
    for (const [k, v] of Object.entries(all)) if (v) next.set(k, v);
    return `/book?${next.toString()}#${anchor}`;
  };
  // A failure finding free times shows as no times, with the clinic's details, not an error page.
  const days = type && format && ready && staff && chosen.length ? await getOnlineSlots(type, chosen, format, place?.id ?? null).catch(() => []) : null;
  const nameOf = new Map(clinicians.map((c) => [c.staffId, c.name]));

  if (types.length === 0 || clinicians.length === 0) {
    return (
      <>
        <PageHeader eyebrow="Book an appointment" title="Online booking is not " accent="open yet" />
        <EmptyState>Please call or email the clinic to book.</EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHeader eyebrow="Book an appointment" title="Book your " accent="appointment" description="Choose the appointment, who you would like to see and a time that suits you." />

      <section aria-labelledby="step-type" className="mb-10 flex flex-col gap-4">
        <h2 id="step-type" className="type-card-title">
          1. Appointment
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {types.map((t) => (
            <li key={t.id}>
              <Link href={`/book?type=${t.id}${staff ? `&staff=${staff}` : ""}#step-how`} aria-current={t.id === type?.id ? "true" : undefined} className="block h-full text-content no-underline">
                <Card className={cn("h-full gap-2 hover:border-secondary-border", t.id === type?.id && "border-secondary-border bg-surface-selected")}>
                  <span className="type-body font-medium">{t.name}</span>
                  <span className="type-small flex items-center gap-3 text-content-muted">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-4" aria-hidden />
                      {t.durationMin} minutes
                    </span>
                    <span className="inline-flex items-center gap-1">
                      {t.formats.includes("in_person") ? <MapPin className="size-4" aria-hidden /> : t.formats.includes("video") ? <Video className="size-4" aria-hidden /> : <Phone className="size-4" aria-hidden />}
                      {formatsLine(t.formats).replace(/^./, (c) => c.toUpperCase())}
                    </span>
                  </span>
                  {t.description ? <span className="type-small text-content-muted">{t.description}</span> : null}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {type && choices ? (
        <section id="step-how" aria-labelledby="step-how-title" className="mb-10 flex scroll-mt-6 flex-col gap-5">
          <h2 id="step-how-title" className="type-card-title">
            2. Your appointment
          </h2>
          {type.formats.length > 1 ? (
            <ChoiceRow label="How you would like to be seen">
              {type.formats.map((f) => (
                <ChoiceLink key={f} href={to({ format: f, place: undefined }, "step-how")} selected={f === format}>
                  {FORMAT_LABEL[f]}
                </ChoiceLink>
              ))}
            </ChoiceRow>
          ) : null}
          {type.subtypes.length > 0 ? (
            <ChoiceRow label="What it is for">
              {type.subtypes.map((k) => (
                <ChoiceLink key={k} href={to({ subtype: k }, "step-how")} selected={k === subtype}>
                  {SUBTYPE_LABEL[k]}
                </ChoiceLink>
              ))}
            </ChoiceRow>
          ) : null}
          {clinics.length > 1 ? (
            <ChoiceRow label="Where">
              {clinics.map((l) => (
                <ChoiceLink key={l.id} href={to({ place: l.id }, "step-how")} selected={l.id === place?.id}>
                  {l.name}
                </ChoiceLink>
              ))}
            </ChoiceRow>
          ) : null}
          {ready ? (
            <Link href="#step-staff" className="type-small text-content-muted">
              Continue to choose who you would like to see
            </Link>
          ) : null}
        </section>
      ) : null}

      {ready ? (
        <section id="step-staff" aria-labelledby="step-staff-title" className="mb-10 flex scroll-mt-6 flex-col gap-4">
          <h2 id="step-staff-title" className="type-card-title">
            {choices ? "3" : "2"}. Who you would like to see
          </h2>
          <ul className="flex flex-wrap gap-2">
            {[{ staffId: "any", name: "First available", jobTitle: "Any of our clinicians" }, ...clinicians].map((c) => (
              <li key={c.staffId}>
                <Link
                  href={to({ staff: c.staffId }, "step-time")}
                  aria-current={c.staffId === staff ? "true" : undefined}
                  className={cn("flex flex-col border px-4 py-2.5 text-content no-underline hover:border-secondary-border", c.staffId === staff ? "border-secondary-border bg-surface-selected" : "border-surface-border bg-surface-raised")}
                >
                  <span className="type-body font-medium">{c.name}</span>
                  <span className="type-small text-content-muted">{c.jobTitle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {type && days ? (
        <section id="step-time" aria-labelledby="step-time-title" className="flex scroll-mt-6 flex-col gap-4">
          <h2 id="step-time-title" className="type-card-title">
            {choices ? "4" : "3"}. Time
          </h2>
          {days.every((d) => d.slots.length === 0) ? (
            <EmptyState>No times are free in the next three weeks. Please choose another clinician, or call the clinic.</EmptyState>
          ) : (
            <div className="flex flex-col gap-5">
              {days
                .filter((d) => d.slots.length > 0)
                .map((d) => (
                  <div key={d.day} className="flex flex-col gap-2">
                    <h3 className="type-body font-medium">{dayHeading(d.day)}</h3>
                    <ul className="flex flex-wrap gap-2">
                      {d.slots.map((slot) => {
                        const time = londonParts(slot.startsAt).time;
                        const href = `/book/details?${new URLSearchParams({ type: type.id, staff: slot.staffId, starts: slot.startsAt, format: format ?? type.formats[0], ...(subtype ? { subtype } : {}), ...(place?.id ?? slot.locationId ? { location: (place?.id ?? slot.locationId) as string } : {}) }).toString()}`;
                        return (
                          <li key={slot.startsAt}>
                            <Button variant="outline" size="sm" asChild>
                              <Link href={href} aria-label={`${time}, ${dayHeading(d.day)}${staff === "any" ? `, with ${nameOf.get(slot.staffId)}` : ""}`}>
                                <span className="tabular-nums">{time}</span>
                              </Link>
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}

function ChoiceRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="type-body font-medium">{label}</p>
      <ul className="flex flex-wrap gap-2">{children}</ul>
    </div>
  );
}

function ChoiceLink({ href, selected, children }: { href: string; selected: boolean; children: React.ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        aria-current={selected ? "true" : undefined}
        className={cn("block border px-4 py-2.5 text-content no-underline hover:border-secondary-border", selected ? "border-secondary-border bg-surface-selected" : "border-surface-border bg-surface-raised")}
      >
        {children}
      </Link>
    </li>
  );
}
