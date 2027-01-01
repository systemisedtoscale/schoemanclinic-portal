import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CalendarDays, Clock, MapPin, UserRound, Video } from "lucide-react";
import { z } from "zod";

import { AddToWaitingList } from "@/components/admin-lists/forms";
import { CancelAppointmentButton, NoShowButton, UndoNoShowButton } from "@/components/booking/book-slot";
import { AppointmentBloodsButton } from "@/components/booking/settings-forms";
import { MoveAppointmentForm } from "@/components/diary/forms";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { isVideoAppointment, SUBTYPE_LABEL, type AppointmentSubtype } from "@/lib/booking/formats";
import { videoLinksFor } from "@/lib/data/appointments";
import { getCurrentUser } from "@/lib/auth/session";
import { getMyStaffId } from "@/lib/data/patient-record";
import { addDays, dayHeading, hasPassed, isDay, londonInstant, londonParts, todayInLondon } from "@/lib/calendar/time";
import { getDiary, getDiaryPeople, getPossibleDuplicates } from "@/lib/data/diary";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Booking · Clinic Hub" };

/** One booking from the diary: who, when and with whom, and, for staff who can open the record, move or cancel. */
export default async function DiaryEntryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ date?: string; noshow?: string }> }) {
  const { id } = await params;
  const { date, noshow } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");

  // The diary is read a day at a time; without a date (a link from a notice), the booking's own row says which day.
  const supabase = await createClient();
  // Read through row-level security: present for staff who can open the record, so a booking that
  // has just been moved or cancelled is still found.
  const own = await supabase.from("appointments").select("starts_at, status, bloods_needed, type:appointment_types(needs_bloods)").eq("id", id).maybeSingle();
  let day = own.data ? londonParts(own.data.starts_at).day : isDay(date) ? date : null;
  const videoLink = (await videoLinksFor([id])).get(id) ?? null;
  const isVideo = (await (await pendingClient()).from("appointments").select("format, subtype, location:locations(kind), kind:appointment_types(location_kind)").eq("id", id).maybeSingle()).data;
  // A booking made with a format follows it; an older one follows the place it was held at.
  const isPhone = isVideo?.format === "phone";
  const videoWithoutLink = !videoLink && isVideoAppointment({ format: isVideo?.format ?? null, placeKind: isVideo?.location?.kind, typeKind: isVideo?.kind?.location_kind });
  if (!day) notFound();
  if (own.data?.status === "cancelled") {
    return (
      <>
        <Link href={`/clinic/diary?view=day&date=${day}`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
          <ArrowLeft className="size-4" aria-hidden />
          Diary
        </Link>
        <PageHeader eyebrow="Booking" title="This booking is " accent="cancelled" description="It no longer shows in the diary. The clinician's calendar is updated where it is connected." />
        {user.roles.some((r) => r === "pa" || r === "admin" || r === "doctor") ? (
          <Link href="/clinic/admin-lists#waiting" className="type-button-label text-content no-underline">
            See who is waiting for a time
          </Link>
        ) : null}
      </>
    );
  }
  const [entries, { clinicians, locations }] = await Promise.all([getDiary(londonInstant(day, "00:00"), londonInstant(addDays(day, 1), "00:00")), getDiaryPeople()]);
  const entry = entries.find((e) => e.id === id);
  if (!entry) notFound();
  day = londonParts(entry.startsAt).day;
  const clinician = clinicians.find((c) => c.staffId === entry.clinicianId);
  const place = locations.find((l) => l.id === entry.locationId);
  const time = londonParts(entry.startsAt).time ?? "";
  const ends = londonParts(entry.endsAt).time ?? "";
  // Today or later; the database refuses a move into the past.
  const future = day >= todayInLondon();
  // A visit that has ended and was never attended can be marked as a no-show by a PA, a doctor or an admin.
  const myStaffId = await getMyStaffId(user.id);
  const isPaOrAdmin = user.roles.some((r) => r === "pa" || r === "admin");
  const mayMark = isPaOrAdmin || (user.roles.includes("doctor") && myStaffId !== null && entry.clinicianId === myStaffId);
  const canMarkNoShow = entry.canOpen && (entry.status === "booked" || entry.status === "confirmed") && hasPassed(entry.endsAt) && mayMark;
  const canUndoNoShow = entry.canOpen && entry.status === "no_show" && isPaOrAdmin;
  const open = entry.status === "booked" || entry.status === "confirmed";
  const bloodsNeeded = own.data?.bloods_needed ?? own.data?.type?.needs_bloods ?? false;
  const canSetBloods = entry.canOpen && entry.source === "clinic_hub" && future && open && user.roles.some((r) => r === "doctor" || r === "nurse" || r === "pa" || r === "admin");
  // For a new online record, an admin or a PA is shown any record that may be the same person.
  const duplicates = entry.newPatient && user.roles.some((r) => r === "admin" || r === "pa") ? await getPossibleDuplicates(entry.patientId) : [];

  return (
    <>
      <Link href={`/clinic/diary?view=day&date=${day}`} className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Diary
      </Link>
      <PageHeader eyebrow={entry.type} title={`${entry.patientName} `} description={`${entry.clinicRef}${entry.status === "no_show" ? ". Did not attend." : entry.status === "completed" ? ". Completed." : "."}`}>
        {videoLink && (entry.status === "booked" || entry.status === "confirmed") ? (
          <Button asChild variant="outline" size="sm">
            <a href={videoLink} target="_blank" rel="noopener noreferrer">
              <Video className="size-3.5" aria-hidden />
              Join the video call<span className="sr-only"> (Google Meet, opens in a new tab)</span>
            </a>
          </Button>
        ) : null}
      </PageHeader>

      {isPhone && (entry.status === "booked" || entry.status === "confirmed") ? (
        <div className="mb-6">
          <Alert>
            <AlertDescription>This is a telephone appointment. The clinician calls the patient on the number held on their record.</AlertDescription>
          </Alert>
        </div>
      ) : null}
      {isVideo?.subtype ? <p className="type-small mb-6 text-content-muted">For: {SUBTYPE_LABEL[isVideo.subtype as AppointmentSubtype] ?? isVideo.subtype}.</p> : null}

      {videoWithoutLink && (entry.status === "booked" || entry.status === "confirmed") ? (
        <div className="mb-6">
          <Alert variant="warning">
            <AlertDescription>
              This video appointment has no joining link yet. The clinician&apos;s Google Calendar may not be connected: they connect it under Calendar. {entry.source === "clinic_hub" ? "Clinic Hub then makes the link and sends it to the patient, and it tries again every morning. If the appointment is soon, send the patient a link yourself." : "This booking was not made in Clinic Hub, so no link is made for it here: please send the patient a link yourself."}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      {noshow === "1" ? (
        <div className="mb-6">
          <Alert variant="info">
            <AlertDescription>Marked as did not attend.</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {entry.newPatient ? (
        <div className="mb-6">
          <Alert variant="info">
            <AlertDescription>
              A new patient booked this online. Before the appointment, a PA or admin checks their details on their record and invites them to the portal.
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      {duplicates.length > 0 ? (
        <div className="mb-6">
          <Alert variant="warning">
            <AlertDescription>
              <p>This new record may be someone already on the clinic&apos;s books. Open each one and compare before you invite them to the portal. Nothing has been merged.</p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
                {duplicates.map((d) => (
                  <li key={d.patientId}>
                    <Link href={`/clinic/patients/${d.patientId}`} className="text-content">
                      {d.clinicRef}
                    </Link>
                    : {d.reason.toLowerCase()}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 shell:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardContent className="flex flex-col gap-3">
            <p className="type-body flex items-center gap-2">
              <CalendarDays className="size-4 text-content-muted" aria-hidden />
              {dayHeading(day)}
            </p>
            <p className="type-body flex items-center gap-2 tabular-nums">
              <Clock className="size-4 text-content-muted" aria-hidden />
              {time} to {ends} ({entry.durationMin} minutes)
            </p>
            <p className="type-body flex items-center gap-2">
              <UserRound className="size-4 text-content-muted" aria-hidden />
              <span className="sr-only">Clinician: </span>
              {clinician?.name ?? "No clinician"}
            </p>
            <p className="type-body flex items-center gap-2">
              <MapPin className="size-4 text-content-muted" aria-hidden />
              <span className="sr-only">Location: </span>
              {place?.name ?? "Not set"}
            </p>
            {entry.canOpen ? (
              <Link href={`/clinic/patients/${entry.patientId}`} className="type-button-label mt-2 text-content no-underline">
                Open their record
              </Link>
            ) : (
              <p className="type-small text-content-muted">Only their care team, PAs and admins can open this patient&apos;s record.</p>
            )}
          </CardContent>
        </Card>

        {canUndoNoShow ? (
          <Card>
            <CardHeader>
              <CardTitle>Marked as did not attend</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="type-body">If this was a mistake, a PA or admin can put it right.</p>
              <UndoNoShowButton appointmentId={entry.id} patientId={entry.patientId} label={`${entry.type} on ${dayHeading(day)} at ${time}`} />
            </CardContent>
          </Card>
        ) : null}

        {canMarkNoShow ? (
          <Card>
            <CardHeader>
              <CardTitle>Did the patient attend?</CardTitle>
            </CardHeader>
            <CardContent>
              <NoShowButton appointmentId={entry.id} patientId={entry.patientId} label={`${entry.type} on ${dayHeading(day)} at ${time}`} />
            </CardContent>
          </Card>
        ) : null}

        {canSetBloods ? (
          <Card>
            <CardHeader>
              <CardTitle>Bloods before this visit</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="type-body">
                {bloodsNeeded ? "Needed. The patient is reminded until they are in, and the team is told a week before." : "Not needed. No blood test reminders go for this appointment."}
              </p>
              <AppointmentBloodsButton id={entry.id} needed={bloodsNeeded} />
            </CardContent>
          </Card>
        ) : null}

        {entry.canOpen && isPaOrAdmin && open && !hasPassed(entry.startsAt) ? (
          <Card>
            <CardHeader>
              <CardTitle>Would another time suit better?</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="type-body">Put them on the waiting list for an earlier or later time. They keep this booking until it is moved.</p>
              <AddToWaitingList
                patientId={entry.patientId}
                appointments={[{ id: entry.id, label: `${entry.type}, ${dayHeading(day)} at ${time}` }]}
                clinicians={clinicians.map((c) => ({ staffId: c.staffId, name: c.name }))}
                clinicianId={entry.clinicianId}
              />
            </CardContent>
          </Card>
        ) : null}

        {entry.canOpen && entry.source === "clinic_hub" && future && open ? (
          <Card>
            <CardHeader>
              <CardTitle>Change this booking</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <MoveAppointmentForm appointmentId={entry.id} staffId={entry.clinicianId} day={day} time={time} clinicians={clinicians.map((c) => ({ staffId: c.staffId, name: c.name }))} />
              <div className="border-t border-surface-border pt-4">
                <CancelAppointmentButton appointmentId={entry.id} patientId={entry.patientId} label={`${entry.type} on ${dayHeading(day)} at ${time}`} />
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
