"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { pendingClient } from "@/lib/supabase/pending";

const schema = z.object({ flagId: z.uuid(), status: z.enum(["new", "seen", "acting", "not_relevant"]) });

/** A clinician marks a flag: seen, acting on it, or not relevant (which hides it until it comes back). */
export async function setFlagStatus(flagId: string, status: "new" | "seen" | "acting" | "not_relevant"): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isStaff) return { error: "Please sign in again." };
  const parsed = schema.safeParse({ flagId, status });
  if (!parsed.success) return { error: "That could not be saved." };
  const { error } = await (await pendingClient()).rpc("set_record_flag_status", { _flag: parsed.data.flagId, _status: parsed.data.status });
  if (error) return { error: error.code === "42501" ? "Only doctors, nurses and longevity coaches mark flags." : "That could not be saved." };
  revalidatePath("/clinic/flags");
  return {};
}
