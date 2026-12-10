"use server";

import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { getMedicineInfo, type MedicineInfo } from "@/lib/medicines/info";

const nameSchema = z.string().trim().min(3).max(120);

/** The information box beside a medicine being added. Doctors only, as only they add medicines. */
export async function lookUpMedicine(name: string): Promise<MedicineInfo | null> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.includes("doctor")) return null;
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) return null;
  return getMedicineInfo(parsed.data);
}
