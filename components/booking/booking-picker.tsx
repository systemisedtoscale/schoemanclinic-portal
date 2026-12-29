import { BookSlotButton } from "@/components/booking/book-slot";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { FORMAT_LABEL, SUBTYPE_LABEL, formatPhrase, formatsLine, isFormat, isSubtype, placeKindFor } from "@/lib/booking/formats";
import type { DaySlots } from "@/lib/booking/slots";
import { dayHeading, londonParts } from "@/lib/calendar/time";
import type { BookingOptions } from "@/lib/data/appointments";

/**
 * Choose a type, how it is held (in person, by video or by telephone), what a follow-up is for where the type
 * asks, a clinician and, for an in-person visit, where. A plain GET form, so the page reloads with free times;
 * then choose a time. Used in the patient portal and on a patient's record in the clinic.
 */
export function BookingPicker({
  action,
  patientId,
  back,
  options,
  typeId,
  staffId,
  days,
  fromDay,
  locationId,
  format: formatParam,
  subtype: subtypeParam,
}: {
  action: string;
  patientId: string;
  back: "portal" | "clinic";
  options: BookingOptions;
  typeId?: string;
  staffId?: string;
  days: DaySlots[] | null;
  /** The first day to offer, carried from free time chosen in the diary. */
  fromDay?: string;
  /** The place asked for. It is checked against the format here. */
  locationId?: string;
  /** The format and kind asked for. They are checked against the type here. */
  format?: string;
  subtype?: string;
}) {
  const type = options.types.find((t) => t.id === typeId);
  const clinician = options.clinicians.find((c) => c.staffId === staffId);
  // The format asked for, if the type offers it; otherwise the type's usual one.
  const format = type ? (isFormat(formatParam) && type.formats.includes(formatParam) ? formatParam : type.formats[0]) : undefined;
  const subtype = type && isSubtype(subtypeParam) && type.subtypes.includes(subtypeParam) ? subtypeParam : undefined;
  const wantedKind = format ? placeKindFor(format) : undefined;
  const places = options.locations.filter((l) => !wantedKind || l.kind === wantedKind);
  // In person at the only clinic needs no choice; with several, the person chooses.
  const place = places.find((l) => l.id === locationId) ?? (format === "in_person" && places.length === 1 ? places[0] : undefined);
  const needsPlace = format === "in_person" && places.length > 1 && !place;
  const needsSubtype = !!type && type.subtypes.length > 0 && !subtype;
  const kindOf = new Map(options.locations.map((l) => [l.id, l.kind]));
  // Only the times the clinician works at a place that suits, and at the place chosen if there is one.
  const shown = days
    ? days.map((d) => ({
        ...d,
        slots: d.slots.filter((s) => {
          if (place) return s.locationId === null || s.locationId === place.id;
          return s.locationId === null || !wantedKind || kindOf.get(s.locationId) === wantedKind;
        }),
      }))
    : null;
  if (options.types.length === 0 || options.clinicians.length === 0) {
    return (
      <EmptyState>
        {options.clinicians.length === 0
          ? back === "portal" ? "There is no clinician to book with yet. Please contact the clinic." : "No clinician can be booked yet. Add clinicians' hours in Booking settings."
          : back === "portal" ? "No appointments can be booked online yet. Please contact the clinic." : "No appointment types yet. An admin adds them in Booking settings."}
      </EmptyState>
    );
  }
  const waiting = needsSubtype ? "Choose what the appointment is for, then show free times." : needsPlace ? "Choose where you would like to be seen, then show free times." : null;
  return (
    <div className="flex flex-col gap-8">
      <form method="get" action={action} className="flex flex-wrap items-end gap-4">
        {fromDay ? <input type="hidden" name="from" value={fromDay} /> : null}
        <div className="flex min-w-56 flex-col gap-1.5">
          <Label htmlFor="book-type">Appointment</Label>
          <Select id="book-type" name="type" defaultValue={type?.id ?? ""} required>
            <option value="" disabled>
              Choose an appointment
            </option>
            {options.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.durationMin} minutes, {formatsLine(t.formats)})
              </option>
            ))}
          </Select>
        </div>
        {type && type.formats.length > 1 ? (
          <div className="flex min-w-48 flex-col gap-1.5">
            <Label htmlFor="book-format">How</Label>
            <Select id="book-format" name="format" defaultValue={format}>
              {type.formats.map((f) => (
                <option key={f} value={f}>
                  {FORMAT_LABEL[f]}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {type && type.subtypes.length > 0 ? (
          <div className="flex min-w-56 flex-col gap-1.5">
            <Label htmlFor="book-subtype">What it is for</Label>
            <Select id="book-subtype" name="subtype" defaultValue={subtype ?? ""} required>
              <option value="" disabled>
                Choose one
              </option>
              {type.subtypes.map((k) => (
                <option key={k} value={k}>
                  {SUBTYPE_LABEL[k]}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="flex min-w-56 flex-col gap-1.5">
          <Label htmlFor="book-staff">With</Label>
          <Select id="book-staff" name="staff" defaultValue={clinician?.staffId ?? ""} required>
            <option value="" disabled>
              Choose a clinician
            </option>
            {options.clinicians.map((c) => (
              <option key={c.staffId} value={c.staffId}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        {type && format && places.length > 1 ? (
          <div className="flex min-w-56 flex-col gap-1.5">
            <Label htmlFor="book-location">Where</Label>
            <Select id="book-location" name="location" defaultValue={place?.id ?? ""} required={format === "in_person"}>
              {format === "in_person" ? (
                <option value="" disabled>
                  Choose a place
                </option>
              ) : (
                <option value="">Anywhere they work</option>
              )}
              {places.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <Button type="submit" variant="outline">
          Show free times
        </Button>
      </form>

      {type && clinician && format && waiting ? <EmptyState>{waiting}</EmptyState> : null}
      {type && clinician && format && shown && !waiting ? (
        shown.every((d) => d.slots.length === 0) ? (
          <EmptyState>{back === "portal" ? "No free times in the next two weeks. Please contact the clinic." : "No free times in the next two weeks for this clinician."}</EmptyState>
        ) : (
          <div className="flex flex-col gap-6">
            {shown
              .filter((d) => d.slots.length > 0)
              .map((d) => (
                <section key={d.day} aria-labelledby={`slots-${d.day}`} className="flex flex-col gap-3">
                  <h2 id={`slots-${d.day}`} className="type-card-title">
                    {dayHeading(d.day)}
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {d.slots.map((slot) => {
                      const time = londonParts(slot.startsAt).time ?? "";
                      const where = format === "in_person" ? (place ? `, at ${place.name}` : ", in person") : `, ${formatPhrase(format)}`;
                      return (
                        <BookSlotButton
                          key={slot.startsAt}
                          patientId={patientId}
                          staffId={clinician.staffId}
                          typeId={type.id}
                          startsAt={slot.startsAt}
                          locationId={place?.id ?? slot.locationId}
                          format={format}
                          subtype={subtype ?? null}
                          back={back}
                          label={time}
                          ariaLabel={`${time}, ${dayHeading(d.day)}`}
                          confirmText={`Book ${type.name}${subtype ? ` (${SUBTYPE_LABEL[subtype].toLowerCase()})` : ""} with ${clinician.name} on ${dayHeading(d.day)} at ${time}${where}?${format === "video" ? " A Google Meet link is made where the clinician's Google Calendar is connected." : ""}${format === "phone" ? " The clinician calls on the number held on the patient's record." : ""}`}
                        />
                      );
                    })}
                  </div>
                </section>
              ))}
          </div>
        )
      ) : null}
    </div>
  );
}
