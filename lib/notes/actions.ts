"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { getMyStaffId } from "@/lib/data/patient-record";
import { sendConsultTasks } from "@/lib/ghl/consult-tasks";
import { todayInLondon } from "@/lib/calendar/time";
import { BLOODS_REQUIRED, composeNote, FOLLOW_UP_IN, MARKERS, readSections, TASK_WHO, type AdminTask, type NoteSections } from "@/lib/notes/structure";
import { isSocial } from "@/lib/patient-messages/channels";
import { pendingClient } from "@/lib/supabase/pending";

export type NoteFormState = { error?: string; saved?: string };

const GENERIC_FAILURE = "We could not save that. Please try again.";
const WRITERS = ["doctor", "nurse", "health_coach"] as const;

async function requireWriter() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((role) => (WRITERS as readonly string[]).includes(role))) redirect("/clinic");
  const staffId = await getMyStaffId(user.id);
  if (!staffId) redirect("/clinic");
  return { user, staffId };
}

/** The database's own messages for a refused change are written for people. Others are not shown. */
function friendly(error: { code?: string; message: string }): string {
  return ["42501", "22023", "23505"].includes(error.code ?? "") ? error.message : GENERIC_FAILURE;
}

const noteFields = z.object({
  title: z.string().trim().min(1, "Give the note a title.").max(200, "Use 200 characters or fewer for the title."),
  body: z.string().trim().min(1, "Write the note: at least one section.").max(60000, "The note is too long."),
});

const taskSchema = z
  .array(
    z.object({
      task: z.string().trim().min(1, "Describe each admin task, or remove the empty row.").max(200, "Keep each admin task under 200 characters."),
      who: z.enum(TASK_WHO),
      due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Give each admin task a due date."),
    }),
  )
  .max(10, "Add up to 10 admin tasks.");

/** The admin task rows from the form (sent as JSON by the form). */
function readTasks(formData: FormData): { tasks: AdminTask[] } | { error: string } {
  const raw = read(formData, "adminTasks");
  if (!raw) return { tasks: [] };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { error: GENERIC_FAILURE };
  }
  const parsed = taskSchema.safeParse(json);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  const today = todayInLondon();
  for (const t of parsed.data) {
    const date = new Date(`${t.due}T12:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== t.due || t.due < today) return { error: "Give each admin task a due date from today on." };
    // Admin tasks go to GoHighLevel: a blood marker named in one is clinical detail, so it stays out.
    const lower = t.task.toLowerCase();
    if (MARKERS.some((m) => lower.includes(m.toLowerCase()))) return { error: "Keep admin tasks free of clinical detail: put the markers in the bloods brief instead." };
  }
  return { tasks: parsed.data };
}

/** The note's sections from the form, its linked appointment, and its text written out from them. */
function readNote(formData: FormData) {
  const sections = readSections(formData);
  if (!sections) return { error: "One section is too long: use 10,000 characters or fewer." } as const;
  const tasks = readTasks(formData);
  if ("error" in tasks) return { error: tasks.error } as const;
  delete sections.admin_tasks;
  // These two become admin task titles, so only the form's own choices are kept.
  if (sections.follow_up_in && !(FOLLOW_UP_IN as readonly string[]).includes(sections.follow_up_in)) delete sections.follow_up_in;
  if (sections.bloods_required && !(BLOODS_REQUIRED as readonly string[]).includes(sections.bloods_required)) delete sections.bloods_required;
  if (tasks.tasks.length) sections.admin_tasks = JSON.stringify(tasks.tasks);
  const appointment = read(formData, "appointmentId");
  if (appointment === undefined) return { error: GENERIC_FAILURE } as const;
  if (appointment !== "" && !z.uuid().safeParse(appointment).success) return { error: GENERIC_FAILURE } as const;
  const appointmentId = appointment === "" ? null : appointment;
  const fields = noteFields.safeParse({ title: read(formData, "title"), body: composeNote(sections) });
  if (!fields.success) return { error: fields.error.issues[0]?.message ?? GENERIC_FAILURE } as const;
  return { title: fields.data.title, body: fields.data.body, sections, tasks: tasks.tasks, appointmentId } as const;
}

/**
 * After signing: the admin tasks go to the patient's GoHighLevel contact (the admin dashboard and the
 * receptionist), and a linked appointment's follow-up steps show the tasks and any bloods to arrange.
 * A step already finished is left alone. Returns the words to add to the "signed" message.
 */
async function afterSigning(patientId: string, appointmentId: string | null, sections: NoteSections, tasks: AdminTask[]): Promise<string> {
  const all = [...tasks];
  if (sections.follow_up_in) all.push({ task: `Book a follow-up appointment in ${sections.follow_up_in}`, who: "Reception", due: tomorrow() });
  if (sections.bloods_required) all.push({ task: "Arrange a blood test", who: "PA", due: tomorrow() });
  let words = "";
  if (all.length) {
    const sent = await sendConsultTasks(patientId, all);
    words = sent === null ? " The admin tasks are in the note; GoHighLevel is not connected for this patient." : sent === all.length ? ` ${sent} admin ${sent === 1 ? "task" : "tasks"} added to GoHighLevel.` : ` ${sent} of ${all.length} admin tasks reached GoHighLevel; add the rest there.`;
  }
  if (appointmentId) {
    const supabase = await pendingClient();
    const { data: current } = await supabase.from("appointment_actions").select("kind, status").eq("appointment_id", appointmentId);
    // Only a step nobody has started is filled in: a colleague's work on it is left alone.
    const started = new Set((current ?? []).filter((r) => r.status !== "not_started").map((r) => r.kind));
    const steps: { kind: string; note: string }[] = [];
    if (all.length) steps.push({ kind: "tasks", note: all.map((t) => `${t.task} (${t.who}, by ${t.due})`).join("; ") });
    if (sections.bloods_required) {
      const bloods = [sections.bloods_required, sections.markers, sections.fasting, sections.hormone_window].filter(Boolean).join("; ");
      steps.push({ kind: "investigations", note: `Bloods: ${bloods}` });
    }
    let failed = false;
    for (const step of steps) {
      if (started.has(step.kind)) continue;
      const { error } = await supabase.rpc("set_appointment_action", { _appointment: appointmentId, _kind: step.kind, _status: "in_progress", _note: step.note.slice(0, 1000) });
      if (error) failed = true;
    }
    if (failed) words += " The appointment's follow-up steps were not updated: set them in Follow-up.";
  }
  return words;
}

/** Tomorrow's date in London. */
function tomorrow(): string {
  const [y, m, d] = todayInLondon().split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
}

function read(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
}

/** The treatment-option confirmations from the form, as columns. Null when the text is too long. */
function readOptions(formData: FormData) {
  const offered = (read(formData, "optionsOffered") ?? "").trim();
  if (offered.length > 5000) return null;
  return {
    all_options_discussed: formData.get("allOptionsDiscussed") === "on",
    customised_options_discussed: formData.get("customisedOptionsDiscussed") === "on",
    nice_options_discussed: formData.get("niceOptionsDiscussed") === "on",
    side_effects_discussed: formData.get("sideEffectsDiscussed") === "on",
    options_offered: offered || null,
  };
}
const OPTIONS_TOO_LONG = "Use 5,000 characters or fewer for the options offered.";

/** A new draft. Signed notes are final, so nothing here corrects one. */
export async function createNote(_state: NoteFormState, formData: FormData): Promise<NoteFormState> {
  const { staffId } = await requireWriter();
  const patientId = z.uuid().safeParse(read(formData, "patientId"));
  if (!patientId.success) return { error: GENERIC_FAILURE };
  const fields = readNote(formData);
  if ("error" in fields) return { error: fields.error };
  const options = readOptions(formData);
  if (!options) return { error: OPTIONS_TOO_LONG };

  const supabase = await pendingClient();
  const { error } = await supabase.from("clinical_notes").insert({
    patient_id: patientId.data,
    author_id: staffId,
    title: fields.title,
    body: fields.body,
    sections: fields.sections,
    appointment_id: fields.appointmentId,
    ...options,
  });
  if (error) return { error: friendly(error) };
  revalidatePath(`/clinic/patients/${patientId.data}`);
  return { saved: "Draft saved. Sign it when it is final." };
}

/** A new note, signed at once: saved exactly as on screen, then made final. */
export async function createAndSignNote(_state: NoteFormState, formData: FormData): Promise<NoteFormState> {
  const { staffId } = await requireWriter();
  const patientId = z.uuid().safeParse(read(formData, "patientId"));
  if (!patientId.success) return { error: GENERIC_FAILURE };
  const fields = readNote(formData);
  if ("error" in fields) return { error: fields.error };
  const options = readOptions(formData);
  if (!options) return { error: OPTIONS_TOO_LONG };
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("clinical_notes")
    .insert({ patient_id: patientId.data, author_id: staffId, title: fields.title, body: fields.body, sections: fields.sections, appointment_id: fields.appointmentId, ...options })
    .select("id")
    .single();
  if (error || !data) return { error: error ? friendly(error) : GENERIC_FAILURE };
  const signed = await supabase.rpc("sign_clinical_note", { _note: data.id });
  if (signed.error) {
    revalidatePath(`/clinic/patients/${patientId.data}`);
    return { error: `Saved as a draft, but not signed: ${friendly(signed.error)}` };
  }
  const extra = await afterSigning(patientId.data, fields.appointmentId, fields.sections, fields.tasks);
  revalidatePath(`/clinic/patients/${patientId.data}`);
  return { saved: `Signed. The note is now final.${extra}` };
}

export async function updateNote(_state: NoteFormState, formData: FormData): Promise<NoteFormState> {
  await requireWriter();
  const noteId = z.uuid().safeParse(read(formData, "noteId"));
  const patientId = z.uuid().safeParse(read(formData, "patientId"));
  if (!noteId.success || !patientId.success) return { error: GENERIC_FAILURE };
  const fields = readNote(formData);
  if ("error" in fields) return { error: fields.error };
  const options = readOptions(formData);
  if (!options) return { error: OPTIONS_TOO_LONG };
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("clinical_notes")
    .update({ title: fields.title, body: fields.body, sections: fields.sections, appointment_id: fields.appointmentId, ...options })
    .eq("id", noteId.data)
    .eq("patient_id", patientId.data)
    .select("id");
  if (error) return { error: friendly(error) };
  if (!data?.length) return { error: "Only the author can change a draft, and a signed note cannot be changed." };
  revalidatePath(`/clinic/patients/${patientId.data}`);
  return { saved: "Draft saved." };
}

/** Saves the text on screen, then signs it, so what is signed is exactly what the author sees. */
export async function signNote(_state: NoteFormState, formData: FormData): Promise<NoteFormState> {
  await requireWriter();
  const noteId = z.uuid().safeParse(read(formData, "noteId"));
  const patientId = z.uuid().safeParse(read(formData, "patientId"));
  if (!noteId.success || !patientId.success) return { error: GENERIC_FAILURE };
  const fields = readNote(formData);
  if ("error" in fields) return { error: fields.error };
  const options = readOptions(formData);
  if (!options) return { error: OPTIONS_TOO_LONG };
  const supabase = await pendingClient();
  const saved = await supabase
    .from("clinical_notes")
    .update({ title: fields.title, body: fields.body, sections: fields.sections, appointment_id: fields.appointmentId, ...options })
    .eq("id", noteId.data)
    .eq("patient_id", patientId.data)
    .select("id, patient_id");
  if (saved.error) return { error: friendly(saved.error) };
  if (!saved.data?.length || saved.data[0]!.patient_id !== patientId.data) return { error: "Only the author can sign a draft." };
  const { error } = await supabase.rpc("sign_clinical_note", { _note: noteId.data });
  if (error) return { error: friendly(error) };
  const extra = await afterSigning(patientId.data, fields.appointmentId, fields.sections, fields.tasks);
  revalidatePath(`/clinic/patients/${patientId.data}`);
  return { saved: `Signed. The note is now final.${extra}` };
}

export async function archiveDraft(_state: NoteFormState, formData: FormData): Promise<NoteFormState> {
  await requireWriter();
  const noteId = z.uuid().safeParse(read(formData, "noteId"));
  const patientId = z.uuid().safeParse(read(formData, "patientId"));
  if (!noteId.success || !patientId.success) return { error: GENERIC_FAILURE };
  const supabase = await pendingClient();
  const { data, error } = await supabase
    .from("clinical_notes")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", noteId.data)
    .select("id");
  if (error) return { error: friendly(error) };
  if (!data?.length) return { error: GENERIC_FAILURE };
  revalidatePath(`/clinic/patients/${patientId.data}`);
  return { saved: "Draft discarded." };
}

const CHANNEL_WORDS: Record<string, string> = {
  email: "email",
  whatsapp: "WhatsApp",
  facebook: "Facebook message",
  instagram: "Instagram message",
  google: "Google message",
  live_chat: "website chat",
};

/**
 * A patient's message, filed as a draft note on their record (a clinical enquiry). The author checks
 * and signs it like any other note. Calls and the clinic's own messages are not filed. Few people may read
 * Facebook and Instagram messages and the whole care team reads notes, so those need `confirmed`.
 */
export async function addMessageToNotes(patientId: string, messageId: string, confirmed = false): Promise<{ error?: string; saved?: string }> {
  const { staffId } = await requireWriter();
  const ids = z.object({ patientId: z.uuid(), messageId: z.uuid() }).safeParse({ patientId, messageId });
  if (!ids.success) return { error: GENERIC_FAILURE };
  const supabase = await pendingClient();
  // Read through the person's session: only a message on a record they can open.
  const { data: message } = await supabase
    .from("patient_messages")
    .select("channel, direction, subject, body, sent_at")
    .eq("id", ids.data.messageId)
    .eq("patient_id", ids.data.patientId)
    .maybeSingle();
  if (!message || message.direction !== "inbound" || message.channel === "call" || !message.body.trim()) {
    return { error: "Only a written message from the patient can be added to their notes." };
  }
  if (isSocial(message.channel) && confirmed !== true) {
    return { error: "Everyone who can open this patient's record will be able to read this message in the notes. Confirm that first." };
  }
  const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/London" }).format(new Date(message.sent_at));
  const kind = CHANNEL_WORDS[message.channel] ?? "message";
  const body = [`The patient wrote by ${kind} on ${when}:`, "", message.subject ? `Subject: ${message.subject}` : null, message.body.trim()]
    .filter((line): line is string => line !== null)
    .join("\n")
    .slice(0, 50000);
  const { error } = await supabase.from("clinical_notes").insert({
    patient_id: ids.data.patientId,
    author_id: staffId,
    title: `Message from the patient, ${when}`.slice(0, 200),
    body,
  });
  if (error) return { error: friendly(error) };
  revalidatePath(`/clinic/patients/${ids.data.patientId}`);
  return { saved: "Added to their notes as a draft. Sign it there when you have checked it." };
}
