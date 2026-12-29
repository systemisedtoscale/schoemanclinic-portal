import "server-only";

import { addDays, londonInstant, londonParts, todayInLondon } from "@/lib/calendar/time";
import { sendEmail } from "@/lib/email/send";
import { clinicianDayEmail } from "@/lib/email/templates/app";
import { getSiteUrl } from "@/lib/env";
import { pushTo } from "@/lib/push/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * The evening before, each clinician gets their next day's appointments: an email and a portal
 * notice, with a link to their diary for that day (Dr Schoeman, 11 December 2026, after a clinician
 * missed a patient). Only times, appointment types and whether it is a video call: no patient names
 * or clinical detail, as with every email. Runs once a day from the evening job.
 */
export async function sendTomorrowLists(): Promise<{ clinicians: number; failed: number }> {
  const admin = createAdminClient();
  const tomorrow = addDays(todayInLondon(), 1);
  const { data, error } = await pendingAdmin(admin)
    .from("appointments")
    .select("starts_at, duration_min, type, clinician_id, format, location:locations(kind, name), kind:appointment_types(location_kind), clinician:staff_profiles(user_id, active, archived_at, profile:profiles(full_name, email, status))")
    .in("status", ["booked", "confirmed"])
    .gte("starts_at", londonInstant(tomorrow, "00:00"))
    .lt("starts_at", londonInstant(addDays(tomorrow, 1), "00:00"))
    .order("starts_at");
  if (error) throw new Error("Could not read tomorrow's appointments.");

  const byClinician = new Map<string, typeof data>();
  for (const row of data) {
    if (!row.clinician_id || !row.clinician?.active || row.clinician.archived_at || row.clinician.profile?.status !== "active") continue;
    byClinician.set(row.clinician_id, [...(byClinician.get(row.clinician_id) ?? []), row]);
  }

  const siteUrl = getSiteUrl();
  let failed = 0;
  for (const [staffId, rows] of byClinician) {
    const first = rows[0]!.clinician!;
    const diaryUrl = `${siteUrl}/clinic/diary?view=day&date=${tomorrow}&staff=${staffId}`;
    const lines = rows.map((r) => {
      const video = r.format ? r.format === "video" : r.location?.kind === "video" || r.kind?.location_kind === "video";
      const how = r.format === "phone" ? "telephone" : video ? "video call" : (r.location?.name ?? "in clinic");
      return `${londonParts(r.starts_at).time} · ${r.type} (${r.duration_min} min) · ${how}`;
    });
    try {
      // One notice a day: a second run of the job adds no duplicate.
      const link = `/clinic/diary?view=day&date=${tomorrow}&staff=${staffId}`;
      const existing = await admin.from("notifications").select("id").eq("user_id", first.user_id).eq("link", link).limit(1);
      if (!existing.data?.length) {
        await admin.from("notifications").insert({
          user_id: first.user_id,
          topic: "appointments",
          title: `Tomorrow: ${rows.length} ${rows.length === 1 ? "appointment" : "appointments"}`,
          body: `First at ${londonParts(rows[0]!.starts_at).time}. Open your diary to see the day.`,
          link,
        });
      }
      await pushTo([first.user_id]);
      const to = first.profile?.email;
      if (to) {
        const sent = await sendEmail({
          to,
          idempotencyKey: `clinician-day-${staffId}-${tomorrow}`,
          ...clinicianDayEmail({ siteUrl, firstName: first.profile?.full_name?.replace(/^(Dr|Prof|Mr|Mrs|Ms|Miss|Mx)\.?\s+/i, "").split(" ")[0], day: tomorrow, lines, diaryUrl }),
        });
        if (!sent.ok) failed += 1;
      }
    } catch {
      failed += 1;
    }
  }
  return { clinicians: byClinician.size, failed };
}
