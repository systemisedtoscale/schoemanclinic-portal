import { BookSlotButton } from "@/components/booking/book-slot";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { DaySlots } from "@/lib/booking/slots";
import { dayHeading, londonParts } from "@/lib/calendar/time";
import type { BookingOptions } from "@/lib/data/appointments";

/**
 * Choose a type and a clinician (a plain GET form, so the page reloads with free times), then a time.
 * Used in the patient portal and on a patient's record in the clinic.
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
  /** The place chosen: times are offered only where the clinician works there. */
  locationId?: string;
}) {
  const type = options.types.find((t) => t.id === typeId);
  const clinician = options.clinicians.find((c) => c.staffId === staffId);
  const place = options.locations.find((l) => l.id === locationId);
  // With a place chosen, only the times the clinician works there (or anywhere).
  const shown = days ? days.map((d) => ({ ...d, slots: d.slots.filter((s) => !place || s.locationId === null || s.locationId === place.id) })) : null;
  if (options.types.length === 0 || options.clinicians.length === 0) {
    return (
      <EmptyState>
        {options.clinicians.length === 0
          ? back === "portal" ? "There is no clinician to book with yet. Please contact the clinic." : "No clinician can be booked yet. Add clinicians' hours in Booking settings."
          : back === "portal" ? "No appointments can be booked online yet. Please contact the clinic." : "No appointment types yet. An admin adds them in Booking settings."}
      </EmptyState>
    );
  }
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
                {t.name} ({t.durationMin} minutes, {t.locationKind === "video" ? "virtual" : "in clinic"})
              </option>
            ))}
          </Select>
        </div>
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
        {options.locations.filter((l) => !type || l.kind === type.locationKind).length > 1 ? (
          <div className="flex min-w-56 flex-col gap-1.5">
            <Label htmlFor="book-location">Where</Label>
            <Select id="book-location" name="location" defaultValue={locationId ?? ""}>
              <option value="">Anywhere they work</option>
              {options.locations
                .filter((l) => !type || l.kind === type.locationKind)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.kind === "video" ? `${l.name} (video call)` : l.name}
                  </option>
                ))}
            </Select>
          </div>
        ) : null}
        <Button type="submit" variant="outline">
          Show free times
        </Button>
      </form>

      {type && clinician && shown ? (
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
                      return (
                        <BookSlotButton
                          key={slot.startsAt}
                          patientId={patientId}
                          staffId={clinician.staffId}
                          typeId={type.id}
                          startsAt={slot.startsAt}
                          locationId={locationId ?? slot.locationId}
                          back={back}
                          label={time}
                          ariaLabel={`${time}, ${dayHeading(d.day)}`}
                          confirmText={`Book ${type.name} with ${clinician.name} on ${dayHeading(d.day)} at ${time}${place ? `, ${place.kind === "video" ? "by video call" : `at ${place.name}`}` : ""}?${type.locationKind === "video" ? " A Google Meet link is made where the clinician's Google Calendar is connected." : ""}`}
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
