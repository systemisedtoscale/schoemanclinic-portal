import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { AddToWaitingList } from "@/components/admin-lists/forms";
import { BookingPicker } from "@/components/booking/booking-picker";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { freeSlots } from "@/lib/booking/slots";
import { hasPassed, isDay } from "@/lib/calendar/time";
import { getBookingOptions, getUpcomingAppointments } from "@/lib/data/appointments";
import { getPatientRecord } from "@/lib/data/patient-record";
import { formatDayDate, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Book an appointment · The Schoeman Clinic" };

/** Staff book for a patient they can open, with any clinician. */
export default async function BookForPatientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string; staff?: string; from?: string; location?: string; format?: string; subtype?: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  const record = await getPatientRecord(id);
  if (!record) notFound();
  const query = await searchParams;
  // PAs and admins keep the waiting list.
  const canAddToList = user.roles.some((r) => r === "pa" || r === "admin");
  const [options, upcoming] = await Promise.all([getBookingOptions(record.id, false), canAddToList ? getUpcomingAppointments(record.id) : []]);
  const type = options.types.find((t) => t.id === query.type);
  const clinician = options.clinicians.find((c) => c.staffId === query.staff);
  // Free time chosen in the diary carries its day: times are offered from then.
  const fromDay = isDay(query.from) ? query.from : undefined;
  const days = type && clinician ? await freeSlots({ staffId: clinician.staffId, clinicianUserId: clinician.profileId, durationMin: type.durationMin, fromDay }) : null;

  return (
    <>
      <Link href={`/clinic/patients/${record.id}`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Back to {record.name}
      </Link>
      <PageHeader eyebrow={record.clinicRef} title="Book for " accent={record.name} description="Free times follow the clinician's hours, their bookings and their Google Calendar if connected." />
      <BookingPicker action={`/clinic/patients/${record.id}/book`} patientId={record.id} back="clinic" options={options} typeId={type?.id} staffId={clinician?.staffId} days={days} fromDay={fromDay} locationId={query.location} format={query.format} subtype={query.subtype} />
      {canAddToList ? (
        <section aria-labelledby="no-time" className="mt-12 flex flex-col gap-3">
          <SectionHeader id="no-time" title="No time that " accent="suits" />
          <p className="type-body max-w-[62ch] text-content-muted">Add them to the waiting list. When a time is freed, Admin lists shows who it suits.</p>
          <AddToWaitingList
            patientId={record.id}
            appointments={upcoming
              .filter((a) => (a.status === "booked" || a.status === "confirmed") && !hasPassed(a.startsAt))
              .map((a) => ({ id: a.id, label: `${a.type}, ${formatDayDate(a.startsAt)}, ${formatTime(a.startsAt)}` }))}
            clinicians={options.clinicians.map((c) => ({ staffId: c.staffId, name: c.name }))}
            clinicianId={clinician?.staffId ?? null}
          />
        </section>
      ) : null}
    </>
  );
}
