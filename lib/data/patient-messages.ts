import "server-only";

import { getStaffPeople } from "@/lib/data/messages";
import type { Channel } from "@/lib/patient-messages/channels";
import { pendingClient } from "@/lib/supabase/pending";
import { createClient } from "@/lib/supabase/server";

/** Patient messages, read through the signed-in person's session: row-level security decides. */

type ConversationRow = {
  lastAt: string;
  lastChannel: Channel;
  lastDirection: "inbound" | "outbound";
  preview: string;
  unread: number;
  /** The team member looking after the conversation. */
  handledBy: string | null;
};
export type InboxRow = ConversationRow & { patientId: string; patientName: string; clinicRef: string };
export type ContactInboxRow = ConversationRow & { contactId: string; label: string };

export type PatientMessage = {
  id: string;
  channel: Channel;
  direction: "inbound" | "outbound";
  subject: string | null;
  body: string;
  sentAt: string;
  sentByName: string | null;
};

export type PatientForMessages = {
  id: string;
  name: string;
  clinicRef: string;
  email: string | null;
  phone: string | null;
  archived: boolean;
  /** The patient's GoHighLevel contact, which their conversation belongs to. */
  contactId: string | null;
};

function conversationRow(r: { last_at: string; last_channel: string; last_direction: string; preview: string; unread: number; handled_by_name: string | null }): ConversationRow {
  return {
    lastAt: r.last_at,
    lastChannel: r.last_channel as Channel,
    lastDirection: r.last_direction === "outbound" ? "outbound" : "inbound",
    preview: r.preview,
    unread: r.unread,
    handledBy: r.handled_by_name,
  };
}

/** Patients' conversations, newest first: the inbox, or those a PA or admin moved to Junk. */
export async function getPatientInbox({ junk = false }: { junk?: boolean } = {}): Promise<InboxRow[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.rpc("patient_conversations", { _junk: junk });
  if (error) throw new Error("Could not load patient messages.");
  return data.map((r) => ({ ...conversationRow(r), patientId: r.patient_id, patientName: r.patient_name, clinicRef: r.clinic_ref }));
}

/**
 * GoHighLevel contacts who are not linked to a patient (leads and others), one row each, newest
 * first, for PAs and admins: the database returns nothing to anyone else.
 */
export async function getContactInbox({ junk = false }: { junk?: boolean } = {}): Promise<ContactInboxRow[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.rpc("contact_conversations", { _junk: junk });
  if (error) throw new Error("Could not load messages from other contacts.");
  return data.map((r) => ({ ...conversationRow(r), contactId: r.ghl_contact_id, label: r.label }));
}

export type ConversationState = { junkedAt: string | null; junkedBy: string | null; handledBy: { id: string; name: string } | null };

/** Whether a conversation is in Junk and who is handling it, for anyone who can read the conversation. */
export async function getConversationState(contactId: string | null): Promise<ConversationState> {
  const none: ConversationState = { junkedAt: null, junkedBy: null, handledBy: null };
  if (!contactId) return none;
  const supabase = await pendingClient();
  const [{ data, error }, people] = await Promise.all([
    supabase.from("conversation_states").select("junked_at, junked_by, handled_by").eq("ghl_contact_id", contactId).maybeSingle(),
    getStaffPeople(),
  ]);
  if (error) throw new Error("Could not load the conversation.");
  if (!data) return none;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "Former colleague";
  return {
    junkedAt: data.junked_at,
    junkedBy: data.junked_by ? nameOf(data.junked_by) : null,
    handledBy: data.handled_by ? { id: data.handled_by, name: nameOf(data.handled_by) } : null,
  };
}

export async function getUnreadPatientMessageCount(): Promise<number> {
  try {
    const [patients, contacts] = await Promise.all([
      getPatientInbox(),
      // Contacts who are not patients, for PAs and admins: the database answers 0 for anyone else.
      pendingClient().then((supabase) => supabase.rpc("contact_unread_count", {} as Record<PropertyKey, never>)),
    ]);
    // Conversations with something unread, as the Unread button counts them.
    return patients.filter((r) => r.unread > 0).length + (contacts.data ?? 0);
  } catch {
    return 0;
  }
}

export async function getPatientForMessages(patientId: string): Promise<PatientForMessages | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("patient_profiles")
    .select("id, first_name, last_name, clinic_ref, contact_email, contact_phone, archived_at, ghl_contact_id")
    .eq("id", patientId)
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    name: `${data.first_name} ${data.last_name}`,
    clinicRef: data.clinic_ref,
    email: data.contact_email,
    phone: data.contact_phone,
    archived: Boolean(data.archived_at),
    contactId: data.ghl_contact_id,
  };
}

/** The latest 300 messages with a patient, oldest first. */
export async function getPatientMessages(patientId: string): Promise<PatientMessage[]> {
  const supabase = await createClient();
  const [{ data, error }, people] = await Promise.all([
    supabase
      .from("patient_messages")
      .select("id, channel, direction, subject, body, sent_at, sent_by")
      .eq("patient_id", patientId)
      .order("sent_at", { ascending: false })
      .limit(300),
    getStaffPeople(),
  ]);
  if (error) throw new Error("Could not load the messages.");
  const names = new Map(people.map((p) => [p.id, p.name]));
  return data.reverse().map((m) => ({
    id: m.id,
    channel: m.channel as Channel,
    direction: m.direction === "outbound" ? "outbound" : "inbound",
    subject: m.subject,
    body: m.body,
    sentAt: m.sent_at,
    sentByName: m.sent_by ? (names.get(m.sent_by) ?? "Former colleague") : null,
  }));
}

/** The latest 300 messages with a contact who is not linked to a patient, oldest first, with their label. */
export async function getContactMessages(contactId: string): Promise<{ label: string | null; messages: PatientMessage[] }> {
  const supabase = await createClient();
  const [{ data, error }, people] = await Promise.all([
    supabase
      .from("patient_messages")
      .select("id, channel, direction, subject, body, sent_at, sent_by, sender_label")
      .eq("ghl_contact_id", contactId)
      .is("patient_id", null)
      .order("sent_at", { ascending: false })
      .limit(300),
    getStaffPeople(),
  ]);
  if (error) throw new Error("Could not load the messages.");
  const names = new Map(people.map((p) => [p.id, p.name]));
  return {
    label: data.find((m) => m.sender_label)?.sender_label ?? null,
    messages: data.reverse().map((m) => ({
      id: m.id,
      channel: m.channel as Channel,
      direction: m.direction === "outbound" ? "outbound" : "inbound",
      subject: m.subject,
      body: m.body,
      sentAt: m.sent_at,
      sentByName: m.sent_by ? (names.get(m.sent_by) ?? "Former colleague") : null,
    })),
  };
}
