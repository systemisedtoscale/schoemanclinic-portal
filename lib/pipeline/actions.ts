"use server";

import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/session";
import { isGhlConfigured } from "@/lib/env";
import { addContactTags } from "@/lib/ghl/client";
import { REACTIVATION_TAG } from "@/lib/pipeline/constants";
import { pendingClient } from "@/lib/supabase/pending";

export type TagState = { error?: string; done?: string };

/**
 * Tags every patient not seen for six months, with nothing booked, in GoHighLevel, where a workflow sends the
 * invitation to book. PAs and admins; the list is read again here, so only patients the database places in that
 * stage are tagged, whatever the browser sent.
 */
export async function tagLapsedPatients(): Promise<TagState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "pa" || r === "admin")) return { error: "Only PAs and admins can do this." };
  if (!isGhlConfigured()) return { error: "GoHighLevel is not connected yet." };
  const supabase = await pendingClient();
  const { data, error } = await supabase.rpc("admin_pipeline");
  if (error) return { error: "Could not load the patients. Please try again." };
  const lapsed = data.filter((r) => r.stage === "lapsed" && r.ghl_contact_id);
  // A patient who chose on registration not to hear news from the clinic is not invited.
  // If that cannot be read, nobody is tagged.
  let optedOut = new Set<string>();
  if (lapsed.length) {
    const read = await supabase.from("patient_registrations").select("patient_id").eq("news_opt_out", true).in("patient_id", lapsed.map((r) => r.patient_id));
    if (read.error) return { error: "Could not check who chose not to hear from the clinic, so nobody was tagged. Please try again." };
    optedOut = new Set(read.data.map((r) => r.patient_id));
  }
  // Suspended or archived patients, and anyone invited in the last 90 days, are skipped. If that cannot
  // be read, nobody is tagged.
  let excluded = new Set<string>();
  if (lapsed.length) {
    const skip = await supabase.rpc("pipeline_invite_exclusions");
    if (skip.error) return { error: "Could not check who was invited recently, so nobody was tagged. Please try again." };
    excluded = new Set(skip.data.map((r) => r.patient_id));
  }
  const invited = lapsed.filter((r) => !optedOut.has(r.patient_id) && !excluded.has(r.patient_id));
  const contacts = [...new Set(invited.map((r) => r.ghl_contact_id as string))];
  if (contacts.length === 0) return { done: "Nobody to tag: everyone listed is booked, has no GoHighLevel contact, chose not to hear from the clinic, or was invited in the last 90 days." };
  // Logged before anything is sent, so the activity log never misses a tag.
  const logged = await supabase.rpc("log_admin_pipeline", { _action: "tagged", _patients: invited.map((r) => r.patient_id) });
  if (logged.error) return { error: "Could not write to the activity log, so nobody was tagged." };
  let failed = 0;
  for (const contactId of contacts) {
    try {
      await addContactTags(contactId, [REACTIVATION_TAG]);
    } catch {
      failed += 1;
    }
  }
  revalidatePath("/clinic/pipeline");
  const tagged = contacts.length - failed;
  return failed
    ? { error: `Tagged ${tagged}; ${failed} could not be tagged in GoHighLevel. Please try again later.` }
    : { done: `Tagged ${tagged} in GoHighLevel with "${REACTIVATION_TAG}". The invitation goes once that tag's workflow is published there.` };
}
