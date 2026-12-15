import "server-only";

import type { ContactKind } from "@/lib/contacts/constants";
import { pendingClient } from "@/lib/supabase/pending";

export type ContactRow = {
  id: string;
  kind: ContactKind;
  name: string;
  organisation: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  fromGhl: boolean;
  archived: boolean;
};

/** The address book, through the person's session (RLS: doctors, nurses, PAs and admins). */
export async function listContacts({ includeArchived = false }: { includeArchived?: boolean } = {}): Promise<ContactRow[]> {
  const supabase = await pendingClient();
  let query = supabase.from("contacts").select("id, kind, name, organisation, email, phone, address, notes, ghl_contact_id, archived_at").order("name").limit(1000);
  if (!includeArchived) query = query.is("archived_at", null);
  const { data, error } = await query;
  if (error || !data) return [];
  return data.map((c) => ({
    id: c.id,
    kind: c.kind as ContactKind,
    name: c.name,
    organisation: c.organisation,
    email: c.email,
    phone: c.phone,
    address: c.address,
    notes: c.notes,
    fromGhl: Boolean(c.ghl_contact_id),
    archived: Boolean(c.archived_at),
  }));
}

/** Contacts a document may be sent to: active, with an email address. */
export async function sendableContacts(): Promise<{ id: string; label: string }[]> {
  const rows = await listContacts();
  return rows
    .filter((c) => c.email)
    .map((c) => ({ id: c.id, label: `${c.name}${c.organisation && c.organisation !== c.name ? `, ${c.organisation}` : ""} (${c.kind === "gp" ? "GP practice" : c.kind}) · ${c.email}` }));
}

export type ContactSendRow = { id: string; what: string; to: string; when: string; sent: boolean | null; by: string };

/** What was sent from a patient's record to contacts, newest first. */
export async function listContactSends(patientId: string): Promise<ContactSendRow[]> {
  const supabase = await pendingClient();
  const { data } = await supabase
    .from("contact_sends")
    .select("id, letter_id, document_id, recipient_name, recipient_email, created_at, sent_at, failed_at, sent_by")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (!data?.length) return [];
  const directory = (await supabase.rpc("get_staff_directory")).data ?? [];
  const names = new Map(directory.map((d) => [d.staff_id, d.full_name]));
  return data.map((s) => ({
    id: s.id,
    what: s.letter_id ? "Letter" : "Document",
    to: `${s.recipient_name} (${s.recipient_email})`,
    when: s.created_at,
    sent: s.sent_at ? true : s.failed_at ? false : null,
    by: names.get(s.sent_by) ?? "A former team member",
  }));
}
