import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PatientSearch } from "@/components/diary/forms";
import { PageHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { isDay } from "@/lib/calendar/time";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "New booking · Clinic Hub" };

/** A new booking from the diary: find the patient, then choose the type, clinician and time. */
export default async function DiaryBookPage({ searchParams }: { searchParams: Promise<{ staff?: string; date?: string; time?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.isStaff) redirect("/clinic");
  // Free time chosen in the diary: the clinician and day go on to the booking.
  const query = await searchParams;
  const staffId = query.staff && /^[0-9a-f-]{36}$/i.test(query.staff) ? query.staff : undefined;
  const day = isDay(query.date) ? query.date : undefined;
  const time = query.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(query.time) ? query.time : undefined;
  return (
    <>
      <Link href="/clinic/diary" className="type-small mb-4 inline-flex items-center gap-1.5 text-content-muted no-underline">
        <ArrowLeft className="size-4" aria-hidden />
        Diary
      </Link>
      <PageHeader
        eyebrow="Diary"
        title="New "
        accent="booking"
        description={
          day && time
            ? `Find the patient, then choose the appointment. Times are offered from ${formatDate(day)}; the free time you chose starts at ${time}.`
            : "Find the patient, then choose the appointment, the clinician and a free time."
        }
      />
      <PatientSearch staffId={staffId} day={day} />
    </>
  );
}
