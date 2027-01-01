"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { pendingClient } from "@/lib/supabase/pending";

export type PromptState = { error?: string; saved?: string };

/** A doctor sets aside a referral noticed in a recorded call. No letter is touched. */
export async function dismissReferralPrompt(_state: PromptState, formData: FormData): Promise<PromptState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.includes("doctor")) return { error: "Only a doctor can dismiss this." };
  const id = z.uuid().safeParse(formData.get("promptId"));
  if (!id.success) return { error: "That could not be saved. Please try again." };
  const { data, error } = await (await pendingClient()).from("referral_prompts").update({ dismissed_at: new Date().toISOString() }).eq("id", id.data).is("dismissed_at", null).select("patient_id");
  if (error) return { error: "That could not be saved. Please try again." };
  if (!data[0]) return { error: "It has already been dismissed. Refresh the page." };
  revalidatePath(`/clinic/patients/${data[0].patient_id}`);
  return { saved: "Dismissed." };
}
