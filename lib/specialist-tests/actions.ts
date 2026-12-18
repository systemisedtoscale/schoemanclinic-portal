"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { getMyStaffId } from "@/lib/data/patient-record";
import { TEST_CATEGORIES, TEST_PROVIDERS, TEST_STATUSES } from "@/lib/specialist-tests/constants";
import { pendingClient } from "@/lib/supabase/pending";

export type SpecialistTestState = { error?: string; saved?: string };

const GENERIC_FAILURE = "We could not do that. Please try again.";
const TRY_LATER = "Too many attempts at once. Please wait a while and try again.";
const EDITORS = ["doctor", "nurse", "pa", "admin"] as const;

async function requireEditor() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => (EDITORS as readonly string[]).includes(r))) return null;
  return user;
}

function friendly(error: { code?: string; message: string }): string {
  return ["42501", "22023"].includes(error.code ?? "") ? error.message : GENERIC_FAILURE;
}

const text = (formData: FormData, key: string) => (typeof formData.get(key) === "string" ? (formData.get(key) as string) : "");

const notes = z
  .string()
  .trim()
  .max(1000, "Use 1,000 characters or fewer for the notes.")
  .transform((v) => v || null);

const addSchema = z
  .object({
    patientId: z.uuid(),
    provider: z.enum(TEST_PROVIDERS, "Choose the provider."),
    providerName: z.string().trim().max(120, "Use 120 characters or fewer for the provider."),
    category: z.enum(TEST_CATEGORIES, "Choose the kind of test."),
    testName: z.string().trim().min(1, "Name the test.").max(160, "Use 160 characters or fewer for the test name."),
    orderedOn: z.iso.date("Enter the date it was ordered."),
    notes,
  })
  .refine((v) => v.provider !== "other" || v.providerName.length > 0, { message: "Name the provider.", path: ["providerName"] });

/** Adds a specialist test to a record, ordered on the date given. */
export async function addSpecialistTest(_state: SpecialistTestState, formData: FormData): Promise<SpecialistTestState> {
  const user = await requireEditor();
  if (!user) return { error: "Only doctors, nurses, PAs and admins add specialist tests." };
  const parsed = addSchema.safeParse({
    patientId: text(formData, "patientId"),
    provider: text(formData, "provider"),
    providerName: text(formData, "providerName"),
    category: text(formData, "category"),
    testName: text(formData, "testName"),
    orderedOn: text(formData, "orderedOn"),
    notes: text(formData, "notes"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("document-upload", user.email))) return { error: TRY_LATER };
  const staffId = await getMyStaffId(user.id);
  if (!staffId) return { error: GENERIC_FAILURE };
  const v = parsed.data;
  const supabase = await pendingClient();
  const { error } = await supabase.from("specialist_tests").insert({
    patient_id: v.patientId,
    provider: v.provider,
    provider_name: v.provider === "other" ? v.providerName : null,
    category: v.category,
    test_name: v.testName,
    ordered_on: v.orderedOn,
    notes: v.notes,
    created_by: staffId,
  });
  if (error) return { error: friendly(error) };
  revalidatePath(`/clinic/patients/${v.patientId}`);
  revalidatePath("/clinic/specialist-tests");
  return { saved: `${v.testName} added.` };
}

const updateSchema = z.object({
  testId: z.uuid(),
  patientId: z.uuid(),
  status: z.enum(TEST_STATUSES, "Choose where the test is."),
  reportDocumentId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  notes,
});

/** Moves a test on (kit sent, sample at the lab, results in, reviewed), links its report, or changes the notes. */
export async function updateSpecialistTest(_state: SpecialistTestState, formData: FormData): Promise<SpecialistTestState> {
  const user = await requireEditor();
  if (!user) return { error: "Only doctors, nurses, PAs and admins change specialist tests." };
  const parsed = updateSchema.safeParse({
    testId: text(formData, "testId"),
    patientId: text(formData, "patientId"),
    status: text(formData, "status"),
    reportDocumentId: text(formData, "reportDocumentId"),
    notes: text(formData, "notes"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  const v = parsed.data;
  if (v.status === "reviewed" && !user.roles.includes("doctor")) return { error: "Only a doctor marks a specialist test as reviewed." };
  if (!(await allowAuthAttempt("document-upload", user.email))) return { error: TRY_LATER };
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("specialist_tests")
    .update({ status: v.status, report_document_id: v.reportDocumentId, notes: v.notes })
    .eq("id", v.testId)
    .eq("patient_id", v.patientId)
    .is("archived_at", null)
    .select("id");
  if (error) return { error: friendly(error) };
  if (!data?.length) return { error: "That test was not found on this record." };
  revalidatePath(`/clinic/patients/${v.patientId}`);
  revalidatePath("/clinic/specialist-tests");
  return { saved: "Saved." };
}

/** Archives a test added by mistake. It leaves the lists; the activity log keeps it. */
export async function archiveSpecialistTest(_state: SpecialistTestState, formData: FormData): Promise<SpecialistTestState> {
  const user = await requireEditor();
  if (!user) return { error: "Only doctors, nurses, PAs and admins change specialist tests." };
  const parsed = z.object({ testId: z.uuid(), patientId: z.uuid() }).safeParse({ testId: text(formData, "testId"), patientId: text(formData, "patientId") });
  if (!parsed.success) return { error: GENERIC_FAILURE };
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("specialist_tests")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", parsed.data.testId)
    .eq("patient_id", parsed.data.patientId)
    .is("archived_at", null)
    .select("id");
  if (error) return { error: friendly(error) };
  if (!data?.length) return { error: "That test was not found on this record." };
  revalidatePath(`/clinic/patients/${parsed.data.patientId}`);
  revalidatePath("/clinic/specialist-tests");
  return { saved: "Archived." };
}
