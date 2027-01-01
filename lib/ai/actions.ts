"use server";

import { betaZodOutputFormat, betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

import { AI_MODEL, aiError, claude, HOUSE_RULES, isAssistantOn } from "@/lib/ai/claude";
import { libraryBlock, libraryHref, readLibrary } from "@/lib/ai/library";
import { recordForAi, type RecordSource } from "@/lib/ai/record";
import { getCurrentUser } from "@/lib/auth/session";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { FOLLOW_UP_KINDS, FOLLOW_UP_STATUSES, type FollowUpKind, type FollowUpStatus } from "@/lib/follow-up/steps";
import { redactNote, scrubTypedText } from "@/lib/letters/redact";
import { pendingClient } from "@/lib/supabase/pending";

export type AskResult = { answer?: string; sources?: RecordSource[]; patients?: { id: string; name: string; clinicRef: string; detail: string }[]; note?: string; error?: string };

const OFF = "The assistant is switched off until the clinic's Anthropic account is set up.";
const TOO_MANY = "Too many questions in the last hour. Please try again later.";
const NAMED = "Please leave patients' names out of the question. To ask about one patient, open their record and ask there.";

/** Does the text name a patient the person can open? Asked of the database; on any doubt, treated as yes. */
async function namesAPatient(text: string): Promise<boolean> {
  const { data, error } = await (await pendingClient()).rpc("text_names_patient", { _text: text });
  return Boolean(error) || data === true;
}
const questionSchema = z.string().trim().min(5, "Ask a question of at least a few words.").max(1000, "Keep the question under 1,000 characters.");
const answerSchema = z.object({ answer: z.string(), sources: z.array(z.string()) });

const leftOutNote = (count: number) =>
  count > 0 ? `The library was too long to read in full: ${count} ${count === 1 ? "part that looked" : "parts that looked"} least related to the question ${count === 1 ? "was" : "were"} left out.` : undefined;

async function staff() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isStaff) return null;
  return user;
}

async function logUse(kind: "ask_record" | "ask_panel" | "ask_library" | "suggest_follow_up", patient: string | null): Promise<boolean> {
  const { error } = await (await pendingClient()).rpc("log_ai_use", { _kind: kind, _patient: patient, _model: AI_MODEL });
  return !error;
}

/**
 * A question about one patient, answered from their record (and the clinic library) with the sources
 * cited. Read through the person's session; logged (who, which patient, never the text); nothing saved.
 */
export async function askRecord(patientId: string, question: string): Promise<AskResult> {
  const user = await staff();
  if (!user) return { error: "Please sign in again." };
  if (!isAssistantOn()) return { error: OFF };
  const ids = z.uuid().safeParse(patientId);
  const q = questionSchema.safeParse(question);
  if (!ids.success) return { error: "That record could not be found." };
  if (!q.success) return { error: q.error.issues[0]?.message };
  if (!(await allowAuthAttempt("assistant", user.email))) return { error: TOO_MANY };
  const record = await recordForAi(ids.data);
  if (!record) return { error: "That record could not be found." };
  // This patient's own details are taken out; any other patient named is refused.
  const asked = scrubTypedText(record.clean(q.data));
  if (await namesAPatient(asked)) return { error: "Please leave other patients' names out of the question." };
  if (!(await logUse("ask_record", ids.data))) return { error: "You cannot ask about this record." };
  const { docs, leftOut } = await readLibrary({ kinds: ["protocol", "prescription", "guide", "training", "research", "other"], budgetChars: 200_000, question: asked });
  const library = libraryBlock(docs);
  try {
    const response = await claude().beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 8000,
      system: [
        { type: "text", text: HOUSE_RULES },
        { type: "text", text: `The clinic's library (cite as [K1], [K2]...):\n${library.text || "(empty)"}`, cache_control: { type: "ephemeral" } },
      ],
      output_config: { effort: "medium", format: betaZodOutputFormat(answerSchema) },
      messages: [
        { role: "user", content: `The patient's record:\n\n${record.text}\n\nQuestion from the clinician: ${asked}\n\nAnswer from the record and the library only, citing ids. List in "sources" every id you cited.` },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return { error: "No answer came back. Try asking it another way." };
    const libraryDocs = new Map(docs.map((d, i) => [`K${i + 1}`, { id: `K${i + 1}`, label: `Library: ${d.title}`, href: libraryHref(d) }]));
    const sources = response.parsed_output.sources.map((s) => record.sources.get(s) ?? libraryDocs.get(s)).filter((s): s is RecordSource => Boolean(s));
    return { answer: response.parsed_output.answer, sources, note: leftOutNote(leftOut) };
  } catch (error) {
    return { error: aiError(error) };
  }
}

/**
 * A question across patients ("whose ferritin is under 30?"). Claude may only use fixed lookups, each
 * limited to patients this person can open; it sees clinic references and values, never names. The
 * screen shows the names from the lookups themselves.
 */
export async function askPanel(question: string): Promise<AskResult> {
  const user = await staff();
  if (!user) return { error: "Please sign in again." };
  if (!isAssistantOn()) return { error: OFF };
  const q = questionSchema.safeParse(question);
  if (!q.success) return { error: q.error.issues[0]?.message };
  if (!(await allowAuthAttempt("assistant", user.email))) return { error: TOO_MANY };
  if (!(await logUse("ask_panel", null))) return { error: "Only the clinic team can ask this." };
  const supabase = await pendingClient();
  const asked = scrubTypedText(q.data);
  if (await namesAPatient(asked)) return { error: NAMED };
  const found = new Map<string, { id: string; name: string; clinicRef: string; detail: string }>();
  // Claude sees a token for each patient (P1, P2...), never the clinic reference; mapped back here.
  const tokens = new Map<string, string>();
  const token = (clinicRef: string | undefined) => {
    if (!clinicRef) return null;
    if (!tokens.has(clinicRef)) tokens.set(clinicRef, `P${tokens.size + 1}`);
    return tokens.get(clinicRef)!;
  };
  const remember = (id: string, name: string, clinicRef: string, detail: string) => {
    if (found.size < 200) found.set(id, { id, name, clinicRef, detail });
  };

  const tools = [
    betaZodTool({
      name: "patients_by_marker",
      description: "Patients whose latest numeric result for a blood marker is within a range. Use the marker's usual name or code, such as Ferritin, Vitamin D, Oestradiol, HbA1c, TSH, ApoB.",
      inputSchema: z.object({ marker: z.string().min(2).max(60), min: z.number().nullable(), max: z.number().nullable() }),
      run: async ({ marker, min, max }) => {
        const { data, error } = await supabase.rpc("panel_latest_marker", { _marker: marker, _min: min, _max: max });
        if (error) return "The lookup failed.";
        for (const r of data ?? []) remember(r.patient_id, r.patient_name, r.clinic_ref, `${r.marker} ${r.value} ${r.unit ?? ""} on ${r.sampled_on}`);
        return JSON.stringify((data ?? []).map((r) => ({ ref: token(r.clinic_ref), marker: r.marker, value: r.value, unit: r.unit, sampled_on: r.sampled_on })));
      },
    }),
    betaZodTool({
      name: "patients_on_medicine",
      description: "Patients taking a medicine or supplement now, by part of its name.",
      inputSchema: z.object({ name: z.string().min(2).max(60) }),
      run: async ({ name }) => {
        const { data, error } = await supabase.rpc("panel_on_medicine", { _name: name });
        if (error) return "The lookup failed.";
        for (const r of data ?? []) remember(r.patient_id, r.patient_name, r.clinic_ref, `${r.medicine}${r.dose ? ` ${r.dose}` : ""} since ${r.started_on}`);
        return JSON.stringify((data ?? []).map((r) => ({ ref: token(r.clinic_ref), medicine: r.medicine, dose: r.dose, kind: r.kind, since: r.started_on })));
      },
    }),
    betaZodTool({
      name: "patients_with_diagnosis",
      description: "Patients with a diagnosis, by part of its label or an ICD-10 code.",
      inputSchema: z.object({ label: z.string().min(2).max(60) }),
      run: async ({ label }) => {
        const { data, error } = await supabase.rpc("panel_with_diagnosis", { _label: label });
        if (error) return "The lookup failed.";
        for (const r of data ?? []) remember(r.patient_id, r.patient_name, r.clinic_ref, `${r.diagnosis} (${r.status})`);
        return JSON.stringify((data ?? []).map((r) => ({ ref: token(r.clinic_ref), diagnosis: r.diagnosis, status: r.status, since: r.diagnosed_on })));
      },
    }),
    betaZodTool({
      name: "appointments_missing_bloods",
      description: "Appointments in the next week whose blood tests are needed and not yet in.",
      inputSchema: z.object({}),
      run: async () => {
        const { data, error } = await supabase.rpc("appointments_missing_bloods");
        if (error) return "The lookup failed.";
        const { data: refs } = await supabase.from("patient_profiles").select("id, clinic_ref").in("id", (data ?? []).map((r) => r.patient_id));
        const refOf = new Map((refs ?? []).map((r) => [r.id, r.clinic_ref]));
        for (const r of data ?? []) remember(r.patient_id, r.patient_name, refOf.get(r.patient_id) ?? "", `Appointment ${r.starts_at.slice(0, 16).replace("T", " ")}`);
        return JSON.stringify((data ?? []).map((r) => ({ ref: token(refOf.get(r.patient_id)), appointment: r.starts_at })));
      },
    }),
  ];

  try {
    const final = await claude().beta.messages.toolRunner({
      model: AI_MODEL,
      max_tokens: 6000,
      system: `${HOUSE_RULES}\nYou answer questions about the clinic's patients using only the lookups given. Patients are identified by a token (such as P3), never by name. Say how many patients match and summarise; the screen lists them with names. If no lookup fits the question, say what you can and cannot look up.`,
      output_config: { effort: "low" },
      tools,
      messages: [{ role: "user", content: asked }],
    });
    const byToken = new Map([...tokens].map(([ref, t]) => [t, ref]));
    const text = final.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("\n")
      .trim()
      .replace(/\bP\d+\b/g, (t) => byToken.get(t) ?? t);
    if (final.stop_reason === "refusal" || !text) return { error: "No answer came back. Try asking it another way." };
    return { answer: text, patients: [...found.values()] };
  } catch (error) {
    return { error: aiError(error) };
  }
}

/** A question to the clinic's library: protocols, guides and research, with the documents cited. */
export async function askLibrary(question: string): Promise<AskResult> {
  const user = await staff();
  if (!user) return { error: "Please sign in again." };
  if (!isAssistantOn()) return { error: OFF };
  const q = questionSchema.safeParse(question);
  if (!q.success) return { error: q.error.issues[0]?.message };
  if (!(await allowAuthAttempt("assistant", user.email))) return { error: TOO_MANY };
  const asked = scrubTypedText(q.data);
  if (await namesAPatient(asked)) return { error: NAMED };
  const { docs, leftOut } = await readLibrary({ budgetChars: 600_000, question: asked });
  if (docs.length === 0) return { error: "Nothing approved in the library is marked for the assistant yet." };
  if (!(await logUse("ask_library", null))) return { error: "Only the clinic team can ask this." };
  const library = libraryBlock(docs);
  try {
    const response = await claude().beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 8000,
      system: [
        { type: "text", text: `${HOUSE_RULES}\nAnswer from the clinic's library only. Where the library is silent or out of date, say so.` },
        { type: "text", text: library.text, cache_control: { type: "ephemeral" } },
      ],
      output_config: { effort: "medium", format: betaZodOutputFormat(answerSchema) },
      messages: [{ role: "user", content: `${asked}\n\nCite documents by id and list every id you cited in "sources".` }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return { error: "No answer came back. Try asking it another way." };
    const byId = new Map(docs.map((d, i) => [`K${i + 1}`, d]));
    const sources = [...new Set(response.parsed_output.sources)].flatMap((s) => {
      const d = byId.get(s);
      return d ? [{ id: s, label: d.title, href: libraryHref(d) }] : [];
    });
    const unsupported = sources.length === 0 ? "This answer cites nothing in the library. Do not rely on it." : undefined;
    return { answer: response.parsed_output.answer, sources, note: [unsupported, leftOutNote(leftOut)].filter(Boolean).join(" ") || undefined };
  } catch (error) {
    return { error: aiError(error) };
  }
}

export type Suggestion = { kind: FollowUpKind; status: FollowUpStatus; note: string };

const suggestionSchema = z.object({
  steps: z.array(z.object({ kind: z.enum(FOLLOW_UP_KINDS), status: z.enum(FOLLOW_UP_STATUSES), note: z.string() })),
});

/**
 * What is left to do after an appointment, suggested from that day's consultation note, for the
 * team to accept step by step. Nothing is saved here.
 */
export async function suggestFollowUp(appointmentId: string): Promise<{ steps?: Suggestion[]; error?: string }> {
  const user = await staff();
  if (!user) return { error: "Please sign in again." };
  if (!isAssistantOn()) return { error: OFF };
  if (!z.uuid().safeParse(appointmentId).success) return { error: "That appointment could not be found." };
  if (!(await allowAuthAttempt("assistant", user.email))) return { error: TOO_MANY };
  const supabase = await pendingClient();
  const appointment = await supabase.from("appointments").select("patient_id, starts_at, type").eq("id", appointmentId).maybeSingle();
  if (!appointment.data) return { error: "That appointment could not be found." };
  const day = appointment.data.starts_at.slice(0, 10);
  const [notes, patient] = await Promise.all([
    supabase
      .from("clinical_notes")
      .select("title, body")
      .eq("patient_id", appointment.data.patient_id)
      .is("archived_at", null)
      .gte("created_at", `${day}T00:00:00Z`)
      .lt("created_at", `${new Date(Date.parse(`${day}T00:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`)
      .order("created_at", { ascending: false })
      .limit(3),
    supabase.from("patient_profiles").select("first_name, last_name, date_of_birth, clinic_ref, contact_email, contact_phone, address_line1, address_line2, city, postcode").eq("id", appointment.data.patient_id).maybeSingle(),
  ]);
  if (!notes.data?.length || !patient.data) return { error: "There is no note from that day to suggest from yet." };
  if (!(await logUse("suggest_follow_up", appointment.data.patient_id))) return { error: "You cannot open this record." };
  const p = patient.data;
  const details = { firstName: p.first_name, lastName: p.last_name, dateOfBirth: p.date_of_birth, clinicRef: p.clinic_ref, email: p.contact_email, phone: p.contact_phone, addressLine1: p.address_line1, addressLine2: p.address_line2, city: p.city, postcode: p.postcode };
  const text = notes.data.map((n) => `${redactNote(n.title, details)}\n${redactNote(n.body, details)}`).join("\n\n---\n\n").slice(0, 30_000);
  try {
    const response = await claude().beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 4000,
      system: `${HOUSE_RULES}\nAfter each appointment the clinic finishes five steps: letter, tasks, prescription, referral, investigations (special investigations such as scans). From the consultation note, say for each step whether it is needed (not_started), clearly not needed (not_needed), or already done in the note (done), with a short note of what to do, such as "Refer to cardiology for echo" or "Repeat HbA1c in 3 months". Only what the note says.`,
      output_config: { effort: "low", format: betaZodOutputFormat(suggestionSchema) },
      messages: [{ role: "user", content: `Appointment: ${appointment.data.type}.\n\nConsultation note:\n${text}` }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return { error: "No suggestion came back." };
    return { steps: response.parsed_output.steps.map((s) => ({ ...s, note: s.note.trim().slice(0, 1000) })) };
  } catch (error) {
    return { error: aiError(error) };
  }
}
