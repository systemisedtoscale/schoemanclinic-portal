"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { CONTACT_KINDS, CONTACT_TAGS } from "@/lib/contacts/constants";
import { syncGhlContacts } from "@/lib/contacts/sync";
import { getMyStaffId } from "@/lib/data/patient-record";
import { getLetter, hasUnreleasedReport } from "@/lib/data/letters";
import { sendEmail } from "@/lib/email/send";
import { contactDocumentEmail } from "@/lib/email/templates/app";
import { getSiteUrl, isGhlConfigured } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { createDirectoryContact, findContact } from "@/lib/ghl/client";
import { letterPdf } from "@/lib/letters/pdf";
import { writesAboutResults } from "@/lib/letters/sections";
import { UnprintableCharacter } from "@/lib/pdf/writer";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin, pendingClient } from "@/lib/supabase/pending";

export type ContactFormState = { error?: string; saved?: string };

const GENERIC_FAILURE = "We could not do that. Please try again.";
const TRY_LATER = "Too many attempts at once. Please wait a while and try again.";
const EDITORS = ["doctor", "pa", "admin"] as const;

function friendly(error: { code?: string; message: string }): string {
  return ["42501", "22023", "23505"].includes(error.code ?? "") ? error.message : GENERIC_FAILURE;
}

async function requireEditor() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => (EDITORS as readonly string[]).includes(r))) return null;
  return user;
}

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => v || null);

const contactSchema = z.object({
  kind: z.enum(CONTACT_KINDS, "Choose what kind of contact this is."),
  name: z.string().trim().min(1, "Give a name.").max(160, "Use 160 characters or fewer for the name."),
  speciality: optional(120),
  organisation: optional(160),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email address.")
    .transform((v) => v || null),
  phone: optional(40),
  address: optional(500),
  notes: optional(2000),
});

function readContact(formData: FormData) {
  const get = (k: string) => (typeof formData.get(k) === "string" ? (formData.get(k) as string) : "");
  return contactSchema.safeParse({ kind: get("kind"), name: get("name"), speciality: get("speciality"), organisation: get("organisation"), email: get("email"), phone: get("phone"), address: get("address"), notes: get("notes") });
}

/** Adds a contact, then adds it to GoHighLevel with its tag (when connected), so both lists match. */
export async function addContact(_state: ContactFormState, formData: FormData): Promise<ContactFormState> {
  const user = await requireEditor();
  if (!user) return { error: "Only doctors, PAs and admins add contacts." };
  const parsed = readContact(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  if (!(await allowAuthAttempt("document-upload", user.email))) return { error: TRY_LATER };
  const staffId = await getMyStaffId(user.id);
  if (!staffId) return { error: GENERIC_FAILURE };
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("contacts")
    .insert({ ...parsed.data, created_by: staffId })
    .select("id")
    .single();
  if (error || !data) return { error: error ? friendly(error) : GENERIC_FAILURE };

  let inGhl = false;
  let alreadyThere = false;
  const tag = CONTACT_TAGS[parsed.data.kind];
  if (tag && isGhlConfigured() && (parsed.data.email || parsed.data.phone)) {
    try {
      // A GoHighLevel contact with this email or phone may be a patient's (a shared number or address),
      // so it is left exactly as it is and not linked here. Only a new one is created (S-484).
      alreadyThere = Boolean(await findContact({ email: parsed.data.email, phone: parsed.data.phone }));
      if (!alreadyThere) {
        const ghlId = await createDirectoryContact({ name: parsed.data.name, organisation: parsed.data.organisation, email: parsed.data.email, phone: parsed.data.phone, tag });
        const linked = await pendingAdmin(createAdminClient()).rpc("set_contact_ghl_id", { _contact: data.id, _ghl_id: ghlId });
        inGhl = !linked.error;
      }
    } catch {
      console.error("A new contact was not added to GoHighLevel.");
    }
  }
  revalidatePath("/clinic/contacts");
  if (alreadyThere) return { saved: "Added here. GoHighLevel already has a contact with this email or phone, so nothing was changed there." };
  return { saved: inGhl ? "Added, and added to GoHighLevel with its tag." : "Added." };
}

/** Changes a contact's details here. A contact copied from GoHighLevel is best changed there: the nightly copy overwrites its name, email and phone. */
export async function updateContact(_state: ContactFormState, formData: FormData): Promise<ContactFormState> {
  const user = await requireEditor();
  if (!user) return { error: "Only doctors, PAs and admins change contacts." };
  const id = z.uuid().safeParse(formData.get("contactId"));
  const parsed = readContact(formData);
  if (!id.success) return { error: GENERIC_FAILURE };
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("contacts").update(parsed.data).eq("id", id.data).select("id");
  if (error) return { error: friendly(error) };
  if (!data?.length) return { error: GENERIC_FAILURE };
  revalidatePath("/clinic/contacts");
  return { saved: "Saved." };
}

/** Archives a contact: it leaves the address book and cannot be sent to; what was sent to it is kept. */
export async function archiveContact(_state: ContactFormState, formData: FormData): Promise<ContactFormState> {
  const user = await requireEditor();
  if (!user) return { error: "Only doctors, PAs and admins archive contacts." };
  const id = z.uuid().safeParse(formData.get("contactId"));
  if (!id.success) return { error: GENERIC_FAILURE };
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("contacts").update({ archived_at: new Date().toISOString() }).eq("id", id.data).is("archived_at", null).select("id");
  if (error) return { error: friendly(error) };
  if (!data?.length) return { error: GENERIC_FAILURE };
  revalidatePath("/clinic/contacts");
  return { saved: "Archived." };
}

/** Copies tagged contacts from GoHighLevel now, rather than waiting for the nightly run. */
export async function syncContactsNow(previous: ContactFormState): Promise<ContactFormState> {
  void previous;
  const user = await requireEditor();
  if (!user) return { error: "Only doctors, PAs and admins can do this." };
  if (!isGhlConfigured()) return { error: "GoHighLevel is not connected." };
  if (!(await allowAuthAttempt("ghl-inbox", user.email))) return { error: TRY_LATER };
  const saved = await syncGhlContacts(40_000);
  revalidatePath("/clinic/contacts");
  return { saved: saved ? `Copied ${saved} ${saved === 1 ? "contact" : "contacts"} from GoHighLevel.` : "Nothing tagged in GoHighLevel yet." };
}

const sendSchema = z.object({
  patientId: z.uuid(),
  contactId: z.uuid("Choose a contact."),
  letterId: z.uuid().optional(),
  documentId: z.uuid().optional(),
});

/**
 * Emails a signed letter or a document from a patient's record to a contact in the address book, never
 * to an address typed in. The database checks the person, the record, the item and the contact, and
 * keeps the sending. A letter that writes about results waits until they are released, as for the GP.
 */
export async function sendToContact(_state: ContactFormState, formData: FormData): Promise<ContactFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa")) return { error: "Only doctors and PAs send documents to a contact." };
  const get = (k: string) => (typeof formData.get(k) === "string" && formData.get(k) !== "" ? (formData.get(k) as string) : undefined);
  const parsed = sendSchema.safeParse({ patientId: get("patientId"), contactId: get("contactId"), letterId: get("letterId"), documentId: get("documentId") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  const { patientId, contactId, letterId, documentId } = parsed.data;
  if (Boolean(letterId) === Boolean(documentId)) return { error: GENERIC_FAILURE };
  if (!(await allowAuthAttempt("document-upload", user.email))) return { error: TRY_LATER };

  // The file, read through the person's own session.
  let file: Buffer;
  let filename: string;
  if (letterId) {
    const letter = await getLetter(patientId, letterId);
    if (!letter || letter.status !== "signed") return { error: "Only a signed letter can be sent." };
    if (writesAboutResults(letter.content) && (await hasUnreleasedReport(patientId))) {
      return { error: "This letter writes about results, and a report for this patient is not released yet. Release it first." };
    }
    try {
      file = (await letterPdf(letter)).pdf;
    } catch (error) {
      return { error: error instanceof UnprintableCharacter ? error.message : GENERIC_FAILURE };
    }
    filename = "letter.pdf";
  } else {
    file = Buffer.alloc(0);
    filename = "document.pdf";
  }

  const supabase = await pendingClient();
  const started = await supabase.rpc("start_contact_send", { _contact: contactId, _letter: letterId ?? null, _document: documentId ?? null });
  const send = started.data?.[0];
  if (started.error || !send) return { error: started.error ? friendly(started.error) : GENERIC_FAILURE };
  // The patient named in the email is the one the item belongs to, never the form's (S-482).
  const finish = (sent: boolean) => pendingAdmin(createAdminClient()).rpc("finish_contact_send", { _send: send.send_id, _sent: sent });
  if (send.patient_id !== patientId) {
    await finish(false);
    return { error: GENERIC_FAILURE };
  }

  if (documentId) {
    const path = send.storage_path ?? "";
    const download = await supabase.storage.from("documents").download(path);
    if (download.error || !download.data) {
      await finish(false);
      return { error: "The document could not be read. Please try again." };
    }
    file = Buffer.from(await download.data.arrayBuffer());
    if (file.byteLength > 15 * 1024 * 1024) {
      await finish(false);
      return { error: "That document is too large to email (15 MB at most)." };
    }
    const ext = path.split(".").pop()?.toLowerCase();
    filename = `document.${ext && /^[a-z0-9]{2,5}$/.test(ext) ? ext : "pdf"}`;
  }

  const patient = await supabase.from("patient_profiles").select("first_name, last_name, date_of_birth").eq("id", send.patient_id).maybeSingle();
  if (!patient.data) {
    await finish(false);
    return { error: GENERIC_FAILURE };
  }
  const sent = await sendEmail({
    to: send.recipient_email,
    ...contactDocumentEmail({
      siteUrl: getSiteUrl(),
      recipientName: send.recipient_name,
      patientName: `${patient.data.first_name} ${patient.data.last_name}`,
      dateOfBirth: formatDate(patient.data.date_of_birth),
      what: letterId ? "letter" : "document",
      senderName: user.fullName,
    }),
    attachments: [{ filename, content: file }],
    idempotencyKey: `contact-send-${send.send_id}`,
  });
  const finished = await finish(sent.ok);
  if (finished.error) console.error("A sending to a contact was not marked finished.");
  revalidatePath(`/clinic/patients/${patientId}`, "layout");
  return sent.ok ? { saved: `Sent to ${send.recipient_name} (${send.recipient_email}).` } : { error: "The email could not be sent. Please try again." };
}
