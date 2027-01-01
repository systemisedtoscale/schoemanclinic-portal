"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { CONSENT_TYPES, CONSENT_VERSION } from "@/lib/consents/constants";
import { RESEARCH_CHOICES, researchChoicesOffered, researchVersion, type ResearchChoice } from "@/lib/consents/research";
import { isNamedResearchOn } from "@/lib/env";
import { isEnvironmentOn } from "@/lib/environment/sync";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

export type ConsentFormState = { error?: string; saved?: string };

/**
 * Records a consent choice. Nothing is overwritten: each change is a new row with the wording's
 * version, and the latest row is the current choice. The database checks the person can act.
 */
export async function setConsent(_state: ConsentFormState, formData: FormData): Promise<ConsentFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.hasPatientView) redirect("/portal");
  const parsed = z
    .object({ patientId: z.uuid(), type: z.enum(CONSENT_TYPES), granted: z.enum(["yes", "no"]) })
    .safeParse({ patientId: formData.get("patientId"), type: formData.get("type"), granted: formData.get("granted") });
  if (!parsed.success) return { error: "We could not save that. Please try again." };
  if (parsed.data.type === "environment" && parsed.data.granted === "yes" && !isEnvironmentOn()) return { error: "This is not offered yet." };
  // Research has its own record, so that an answer here also ends named research.
  if (parsed.data.type === "research") {
    const saved = await saveResearchChoice(parsed.data.patientId, parsed.data.granted === "yes" ? "anonymised" : "none", CONSENT_VERSION, false);
    if (saved !== "saved") return { error: "We could not save that. Please try again." };
    revalidatePath("/portal/privacy");
    return { saved: parsed.data.granted === "yes" ? "Consent given." : "Consent withdrawn. The clinic team can see this on your record." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("consents").insert({
    patient_id: parsed.data.patientId,
    // "environment" is a value the generated types do not know yet (see lib/consents/constants.ts).
    consent_type: parsed.data.type as Exclude<typeof parsed.data.type, "environment">,
    version: CONSENT_VERSION,
    granted: parsed.data.granted === "yes",
  });
  if (error) return { error: "We could not save that. Please try again." };
  revalidatePath("/portal/privacy");
  return { saved: parsed.data.granted === "yes" ? "Consent given." : "Consent withdrawn. The clinic team can see this on your record." };
}

async function saveResearchChoice(patientId: string, choice: ResearchChoice, version: string, inPerson: boolean): Promise<"saved" | "patient_said_no" | "failed"> {
  const { error } = await (await pendingClient()).rpc("set_research_choice", { _patient: patientId, _choice: choice, _version: version, _in_person: inPerson });
  if (!error) return "saved";
  return error.hint === "patient_said_no" ? "patient_said_no" : "failed";
}

const researchSchema = z.object({ patientId: z.uuid(), choice: z.enum(RESEARCH_CHOICES, { message: "Choose one of the options." }) });

/** Reads the choice, refusing named research while it is switched off. */
function readResearch(formData: FormData): { error: string } | z.infer<typeof researchSchema> {
  const parsed = researchSchema.safeParse({ patientId: formData.get("patientId"), choice: formData.get("researchChoice") });
  if (!parsed.success) return { error: "Choose one of the options." };
  if (!researchChoicesOffered(isNamedResearchOn()).includes(parsed.data.choice)) return { error: "This is not offered yet." };
  return parsed.data;
}

/** The patient, or a guardian who can act, chooses none, anonymised or named research. */
export async function setResearchChoice(_state: ConsentFormState, formData: FormData): Promise<ConsentFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.hasPatientView) redirect("/portal");
  const choice = readResearch(formData);
  if ("error" in choice) return choice;
  if ((await saveResearchChoice(choice.patientId, choice.choice, researchVersion(isNamedResearchOn()), false)) !== "saved") return { error: "We could not save that. Please try again." };
  revalidatePath("/portal/privacy");
  return { saved: "Your choice is saved. The clinic team can see it on your record." };
}

/** A doctor, nurse or health coach records the choice a patient gave them in person. */
export async function recordResearchChoice(_state: ConsentFormState, formData: FormData): Promise<ConsentFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "nurse" || r === "health_coach")) return { error: "Only doctors, nurses and health coaches record this." };
  const choice = readResearch(formData);
  if ("error" in choice) return choice;
  const outcome = await saveResearchChoice(choice.patientId, choice.choice, researchVersion(isNamedResearchOn()), true);
  if (outcome === "patient_said_no") return { error: "The patient said no themselves in their portal, so only they can change it, on their privacy page." };
  if (outcome === "failed") return { error: "That could not be saved. Please try again." };
  revalidatePath(`/clinic/patients/${choice.patientId}`);
  return { saved: "The research choice is recorded." };
}
