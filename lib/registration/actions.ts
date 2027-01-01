"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { getMyRegistration } from "@/lib/data/registration";
import { RESEARCH_CHOICES, RESEARCH_CHOICE_VERSION } from "@/lib/consents/research";
import { isNamedResearchOn } from "@/lib/env";
import { extensionFor, fileKind, MAX_FILE_BYTES } from "@/lib/files";
import { DEFAULT_COUNTRY, GENDERS, GP_SHARING, HEARD_ABOUT, REGISTRATION_VERSION, TITLES } from "@/lib/registration/constants";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

export type RegistrationFormState = { error?: string; saved?: string; sentAt?: number };

const GENERIC_FAILURE = "We could not save that. Please try again.";
const PHONE = /^\+?[0-9 ()-]{7,20}$/;
/** A drawn signature: a PNG from the signing pad, at most about 300 KB. */
const SIGNATURE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const MAX_SIGNATURE_CHARS = 400_000;

/** The database's messages are written for people; anything else becomes a plain failure. */
function friendly(message: string | undefined): string {
  const known = [
    "Confirm your details and agree to continue.",
    "Agree to register a payment card to continue.",
    "Choose how you would like to hear from us.",
    "Sign the form to continue.",
    "Choose your sex at birth.",
    "Upload a copy of your photo ID.",
    "Answer every question marked as needed.",
    "You do not need to complete this form.",
    "This form is already complete.",
    "Only a patient, or a guardian who can act for them, can complete this form.",
  ];
  return known.find((k) => message?.includes(k)) ?? GENERIC_FAILURE;
}

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

const required = (message: string, max: number) => z.string({ message }).trim().min(1, message).max(max, `${message} Use ${max} characters or fewer.`);
const optional = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer for ${label}.`)
    .optional();

const schema = z.object({
  title: z.enum(TITLES, { message: "Choose a title." }),
  preferredName: optional("the preferred name", 80),
  addressLine1: required("Enter the first line of the address.", 200),
  addressLine2: optional("the second line of the address", 200),
  town: required("Enter the town or city.", 120),
  postcode: required("Enter the postcode.", 20),
  country: optional("the country", 80),
  gender: z.enum(GENDERS).optional(),
  phone: z.string({ message: "Enter a mobile number, including the country code." }).trim().regex(PHONE, "Enter a mobile number, including the country code."),
  nextOfKinName: required("Enter your next of kin's name.", 120),
  nextOfKinRelationship: required("Enter your next of kin's relationship to you.", 80),
  nextOfKinPhone: z.string({ message: "Enter your next of kin's telephone number." }).trim().regex(PHONE, "Enter your next of kin's telephone number."),
  gpName: required("Enter your GP's name.", 120),
  gpPractice: required("Enter your GP practice's name and address.", 400),
  gpSharing: z.enum(GP_SHARING.map((g) => g.value) as ["yes", "no", "ask"], { message: "Tell us whether we may share letters and results with your GP." }),
  otherSpecialists: optional("other specialists", 1000),
  sex: z.enum(["F", "M"], { message: "Choose your sex at birth." }),
  occupation: required("Enter your occupation.", 120),
  mainReason: required("Tell us the main reason for your visit.", 2000),
  concernDuration: required("Tell us how long you have had this concern.", 500),
  healthGoals: required("Tell us your top three health goals for the next 12 months.", 2000),
  heardAbout: z.enum(HEARD_ABOUT, { message: "Tell us how you heard about us." }),
  referredBy: optional("who referred you", 200),
  agreed: z.literal("on", { message: "Confirm and agree to the consent statements to continue." }),
  cardAgreed: z.literal("on", { message: "Agree to register a payment card to continue." }),
  news: z.enum(["yes", "no"], { message: "Choose how you would like to hear from us." }),
  signedName: required("Type your full name as your signature.", 200),
  signature: z
    .string({ message: "Sign the form to continue." })
    .max(MAX_SIGNATURE_CHARS, "That signature is too large. Clear it and sign again.")
    .regex(SIGNATURE, "Sign the form to continue."),
});

/**
 * A new patient completes the registration form, once: for themselves, or a guardian who can act for them. The photo ID goes to its own private
 * store first; the database then writes the registration, fills the gaps on their record, and keeps a permanent
 * copy of the form. Nothing is written if the form is not complete.
 */
export async function submitRegistration(_state: RegistrationFormState, formData: FormData): Promise<RegistrationFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.hasPatientView) redirect("/portal");
  // A guardian names the patient; the database checks again that they may act for them.
  const named = z.uuid().safeParse(formData.get("patientId"));
  const me = await getMyRegistration(named.success ? named.data : undefined);
  if (!me || !me.needed || !me.mayComplete) redirect("/portal");

  const parsed = schema.safeParse({
    title: field(formData, "title"),
    preferredName: field(formData, "preferredName"),
    addressLine1: field(formData, "addressLine1"),
    addressLine2: field(formData, "addressLine2"),
    town: field(formData, "town"),
    postcode: field(formData, "postcode"),
    country: field(formData, "country") ?? DEFAULT_COUNTRY,
    gender: field(formData, "gender"),
    phone: field(formData, "phone"),
    nextOfKinName: field(formData, "nextOfKinName"),
    nextOfKinRelationship: field(formData, "nextOfKinRelationship"),
    nextOfKinPhone: field(formData, "nextOfKinPhone"),
    gpName: field(formData, "gpName"),
    gpPractice: field(formData, "gpPractice"),
    gpSharing: field(formData, "gpSharing"),
    otherSpecialists: field(formData, "otherSpecialists"),
    sex: field(formData, "sex"),
    occupation: field(formData, "occupation"),
    mainReason: field(formData, "mainReason"),
    concernDuration: field(formData, "concernDuration"),
    healthGoals: field(formData, "healthGoals"),
    heardAbout: field(formData, "heardAbout"),
    referredBy: field(formData, "referredBy"),
    agreed: field(formData, "agreed"),
    cardAgreed: field(formData, "cardAgreed"),
    news: field(formData, "news"),
    signedName: field(formData, "signedName"),
    signature: field(formData, "signature"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };

  // Asked only once its wording is approved and switched on.
  const research = isNamedResearchOn() ? z.enum(RESEARCH_CHOICES).safeParse(field(formData, "researchChoice")) : null;
  if (research && !research.success) return { error: "Choose whether you would like to take part in research." };

  const file = formData.get("identity");
  if (!(file instanceof File) || file.size === 0) return { error: "Upload a copy of your photo ID: a passport or a driving licence." };
  if (file.size > MAX_FILE_BYTES) return { error: "That file is over 10 MB. Send a smaller one." };
  if (!(await allowAuthAttempt("document-upload", user.email))) return { error: "Too many attempts at once. Please wait a while and try again." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = fileKind(bytes);
  if (!type) return { error: "Send the photo ID as a PDF, JPEG or PNG file." };

  const supabase = await createClient();
  const path = `${me.patientId}/${randomUUID()}.${extensionFor(type)}`;
  const upload = await supabase.storage.from("identity").upload(path, bytes, { contentType: type, upsert: false });
  if (upload.error) return { error: "The file could not be saved. Please choose it again and try again." };

  // Before the form itself: a choice that cannot be saved is said now, while they can still answer again.
  if (research) {
    const saved = await (await pendingClient()).rpc("set_research_choice", { _patient: me.patientId, _choice: research.data, _version: RESEARCH_CHOICE_VERSION, _in_person: false });
    if (saved.error) return { error: GENERIC_FAILURE };
  }

  const d = parsed.data;
  const { error } = await supabase.rpc("submit_registration", {
    _d: {
      patient_id: named.success ? me.patientId : "",
      title: d.title,
      preferred_name: d.preferredName ?? "",
      address_line1: d.addressLine1,
      address_line2: d.addressLine2 ?? "",
      town: d.town,
      postcode: d.postcode,
      country: d.country ?? DEFAULT_COUNTRY,
      gender: d.gender ?? "",
      phone: d.phone,
      sex: d.sex,
      next_of_kin_name: d.nextOfKinName,
      next_of_kin_relationship: d.nextOfKinRelationship,
      next_of_kin_phone: d.nextOfKinPhone,
      gp_name: d.gpName,
      gp_practice: d.gpPractice,
      gp_sharing: d.gpSharing,
      other_specialists: d.otherSpecialists ?? "",
      occupation: d.occupation,
      main_reason: d.mainReason,
      concern_duration: d.concernDuration,
      health_goals: d.healthGoals,
      heard_about: d.heardAbout,
      referred_by: d.referredBy ?? "",
      identity_path: path,
      agreed: true,
      card_agreed: true,
      news: d.news,
      signed_name: d.signedName,
      signature_png: d.signature,
      version: REGISTRATION_VERSION,
    },
  });
  if (error) return { error: friendly(error.message) };

  revalidatePath("/portal", "layout");
  // The medical history questionnaire follows straight away (Dr Schoeman, 16 December 2026).
  redirect(named.success ? `/portal/questionnaire?patient=${me.patientId}` : "/portal/questionnaire");
}

/** A PA or admin marks a patient's photo ID as checked, once. */
export async function checkIdentity(_state: RegistrationFormState, formData: FormData): Promise<RegistrationFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "pa" || r === "admin")) redirect("/clinic");
  const id = z.uuid().safeParse(formData.get("patientId"));
  if (!id.success) return { error: GENERIC_FAILURE };
  const supabase = await createClient();
  const { error } = await supabase.rpc("check_identity", { _patient: id.data });
  if (error) return { error: error.message.includes("already checked") ? "This identity is already checked." : "You cannot check this identity." };
  revalidatePath(`/clinic/patients/${id.data}`);
  return { saved: "Marked as checked.", sentAt: Date.now() };
}
