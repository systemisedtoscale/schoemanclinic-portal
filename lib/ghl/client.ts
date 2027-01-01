import "server-only";

import { getGhlEnv } from "@/lib/env";

/**
 * GoHighLevel API v2, for the few calls Clinic Hub makes: find or create a contact, send them a
 * message, and read their conversations back. Every call is server-side, with the clinic's Private
 * Integration token.
 */

const BASE = "https://services.leadconnectorhq.com";
const API_VERSION = "2021-07-28";
// The conversations API is versioned separately.
const CONVERSATIONS_VERSION = "2021-04-15";
const TIMEOUT_MS = 10_000;

export class GhlError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown, options: { method?: "GET" | "POST" | "PUT" | "DELETE"; version?: string } = {}): Promise<T> {
  const env = getGhlEnv();
  const method = options.method ?? "POST";
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GHL_PRIVATE_TOKEN}`,
      Version: options.version ?? API_VERSION,
      ...(method === "POST" || method === "PUT" ? { "Content-Type": "application/json" } : {}),
      Accept: "application/json",
    },
    ...(method === "POST" || method === "PUT" ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await response.json().catch(() => ({}))) as T & { message?: string };
  // The message names the call only: GoHighLevel's replies can echo contact details.
  if (!response.ok) throw new GhlError(`GoHighLevel ${path} failed`, response.status);
  return json;
}

export type ContactDetails = { firstName: string; lastName: string; email?: string | null; phone?: string | null };

/** Finds the contact by email or phone, or creates it. Returns the GoHighLevel contact id. */
export async function upsertContact(details: ContactDetails): Promise<string> {
  const env = getGhlEnv();
  const result = await call<{ contact?: { id?: string } }>("/contacts/upsert", {
    locationId: env.GHL_LOCATION_ID,
    firstName: details.firstName,
    lastName: details.lastName,
    ...(details.email ? { email: details.email } : {}),
    ...(details.phone ? { phone: details.phone } : {}),
  });
  if (!result.contact?.id) throw new GhlError("GoHighLevel returned no contact id", 502);
  return result.contact.id;
}

export type SentMessage = { messageId: string | null; conversationId: string | null };

function sent(result: { messageId?: string; conversationId?: string; emailMessageId?: string }): SentMessage {
  return { messageId: result.messageId ?? result.emailMessageId ?? null, conversationId: result.conversationId ?? null };
}

/** An email from the clinic's GoHighLevel, so it sits in the contact's conversation history. */
export async function sendEmail(contactId: string, subject: string, html: string): Promise<SentMessage> {
  return sent(await call("/conversations/messages", { type: "Email", contactId, subject, html }, { version: CONVERSATIONS_VERSION }));
}

/**
 * A WhatsApp message. GoHighLevel sends it as a text, and the clinic's plug-in diverts the clinic's
 * texts to WhatsApp, so the patient receives it on WhatsApp.
 */
export async function sendWhatsApp(contactId: string, message: string): Promise<SentMessage> {
  return sent(await call("/conversations/messages", { type: "SMS", contactId, message }, { version: CONVERSATIONS_VERSION }));
}

/** Finds a contact by email or phone without creating one. */
export async function findContact(details: { email?: string | null; phone?: string | null }): Promise<string | null> {
  const env = getGhlEnv();
  for (const [key, value] of [["email", details.email], ["number", details.phone]] as const) {
    if (!value) continue;
    const query = new URLSearchParams({ locationId: env.GHL_LOCATION_ID, [key]: value });
    const result = await call<{ contact?: { id?: string } | null }>(`/contacts/search/duplicate?${query}`, undefined, { method: "GET" });
    if (result.contact?.id) return result.contact.id;
  }
  return null;
}

/** A contact's name, email and phone, to show who an unknown sender is. */
/** A contact's name and details, and the channels they asked not to be contacted on (`dnd`: all of them). */
export async function getContact(contactId: string): Promise<{ name: string; email: string | null; phone: string | null; dnd: boolean; dndChannels: string[] } | null> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(contactId)) return null;
  const result = await call<{ contact?: { firstName?: string; lastName?: string; contactName?: string; email?: string; phone?: string; dnd?: boolean; dndSettings?: Record<string, { status?: string } | undefined> } }>(
    `/contacts/${contactId}`,
    undefined,
    { method: "GET" },
  );
  const c = result.contact;
  if (!c) return null;
  const name = [c.firstName, c.lastName].filter(Boolean).join(" ") || c.contactName || "";
  const dndChannels = Object.entries(c.dndSettings ?? {})
    .filter(([, setting]) => setting?.status === "active")
    .map(([channel]) => channel);
  return { name, email: c.email ?? null, phone: c.phone ?? null, dnd: c.dnd === true, dndChannels };
}

export type Direction = "inbound" | "outbound";

export type GhlMessage = {
  id: string;
  conversationId: string;
  /** Null when GoHighLevel does not say here: for an email, ask for the email itself. */
  direction: Direction | null;
  messageType: string;
  body: string;
  dateAdded: string;
  /** Every email in the thread this message stands for. */
  emailIds: string[];
};

/** The ids of a contact's conversations. */
export async function contactConversations(contactId: string): Promise<string[]> {
  const env = getGhlEnv();
  const query = new URLSearchParams({ locationId: env.GHL_LOCATION_ID, contactId, limit: "20" });
  const result = await call<{ conversations?: { id?: string }[] }>(`/conversations/search?${query}`, undefined, { method: "GET", version: CONVERSATIONS_VERSION });
  return (result.conversations ?? []).map((c) => c.id).filter((id): id is string => typeof id === "string");
}

type RawMessage = { id?: string; direction?: string; messageType?: string; body?: string; dateAdded?: string; meta?: { email?: { messageIds?: string[]; direction?: string } } };

const asDirection = (value: unknown): Direction | null => (value === "inbound" || value === "outbound" ? value : null);
const emailIdsOf = (m: RawMessage) => (m.meta?.email?.messageIds ?? []).filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id));
/** An email's direction comes from the email: the message around it can leave it out, and a thread has no single one. */
function directionOf(m: RawMessage): Direction | null {
  const isEmail = /EMAIL$/i.test(m.messageType ?? "") || Boolean(m.meta?.email);
  if (!isEmail) return asDirection(m.direction);
  return emailIdsOf(m).length === 1 ? asDirection(m.meta?.email?.direction) : null;
}

const isComplete = (m: RawMessage): m is RawMessage & { id: string; dateAdded: string } => typeof m.id === "string" && typeof m.dateAdded === "string";
const toMessage = (m: RawMessage & { id: string; dateAdded: string }, conversationId: string): GhlMessage => ({
  id: m.id,
  conversationId,
  direction: directionOf(m),
  messageType: m.messageType ?? "",
  body: m.body ?? "",
  dateAdded: m.dateAdded,
  emailIds: emailIdsOf(m),
});

// GoHighLevel allows 100 requests in 10 seconds for everything the clinic does there, so single emails
// are asked for at most four times a second.
const PACE_MS = 250;
let nextTurn = 0;
async function takeTurn() {
  const wait = Math.max(nextTurn - Date.now(), 0);
  nextTurn = Date.now() + wait + PACE_MS;
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
}

/** GoHighLevel is turning requests away (too many, or not allowed): stop, and try again another time. */
export const isRefused = (error: unknown) => error instanceof GhlError && [401, 403, 429].includes(error.status);
/** GoHighLevel no longer has this, and asking again will not help. */
const isGone = (error: unknown) => error instanceof GhlError && [400, 404, 422].includes(error.status);

/** A page of a conversation's messages, newest first. */
export async function conversationMessages(conversationId: string, lastMessageId?: string): Promise<{ messages: GhlMessage[]; nextPage: string | null }> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(conversationId)) return { messages: [], nextPage: null };
  const query = new URLSearchParams({ limit: "100", ...(lastMessageId ? { lastMessageId } : {}) });
  const result = await call<{ messages?: { messages?: RawMessage[]; nextPage?: boolean; lastMessageId?: string } }>(
    `/conversations/${conversationId}/messages?${query}`,
    undefined,
    { method: "GET", version: CONVERSATIONS_VERSION },
  );
  const page = result.messages ?? {};
  const messages = (page.messages ?? [])
    .filter(isComplete)
    .map((m) => toMessage(m, conversationId));
  return { messages, nextPage: page.nextPage && page.lastMessageId ? page.lastMessageId : null };
}

export type GhlEmail = { subject: string; body: string; direction: Direction | null; dateAdded: string | null };

/** One email in full. Null if GoHighLevel no longer has it. */
export async function emailMessage(emailMessageId: string): Promise<GhlEmail | null> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(emailMessageId)) return null;
  await takeTurn();
  type Raw = { subject?: string; body?: string; direction?: string; dateAdded?: string };
  try {
    const result = await call<{ emailMessage?: Raw } & Raw>(`/conversations/messages/email/${emailMessageId}`, undefined, { method: "GET", version: CONVERSATIONS_VERSION });
    const email = result.emailMessage ?? result;
    return { subject: email.subject ?? "", body: email.body ?? "", direction: asDirection(email.direction), dateAdded: typeof email.dateAdded === "string" ? email.dateAdded : null };
  } catch (error) {
    if (isGone(error)) return null;
    throw error;
  }
}

/** One message of a conversation by its id. Null if GoHighLevel no longer has it. */
export async function messageById(id: string, conversationId: string): Promise<GhlMessage | null> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
  await takeTurn();
  try {
    const result = await call<{ message?: RawMessage } & RawMessage>(`/conversations/messages/${id}`, undefined, { method: "GET", version: CONVERSATIONS_VERSION });
    const message = result.message ?? result;
    return isComplete(message) ? toMessage(message, conversationId) : null;
  } catch (error) {
    if (isGone(error)) return null;
    throw error;
  }
}

export type ConversationSummary = { id: string; contactId: string; lastMessageDate: number };

/**
 * A page of the clinic's conversations, most recent activity first. `before` continues from the
 * last conversation of the previous page (its lastMessageDate).
 */
export async function listConversations(options: { limit?: number; before?: number } = {}): Promise<ConversationSummary[]> {
  const env = getGhlEnv();
  const query = new URLSearchParams({
    locationId: env.GHL_LOCATION_ID,
    limit: String(Math.min(Math.max(options.limit ?? 50, 1), 100)),
    sort: "desc",
    sortBy: "last_message_date",
    ...(options.before ? { startAfterDate: String(options.before) } : {}),
  });
  const result = await call<{ conversations?: { id?: string; contactId?: string; lastMessageDate?: number | string }[] }>(`/conversations/search?${query}`, undefined, {
    method: "GET",
    version: CONVERSATIONS_VERSION,
  });
  return (result.conversations ?? [])
    .map((c) => ({ id: c.id, contactId: c.contactId, lastMessageDate: typeof c.lastMessageDate === "string" ? Date.parse(c.lastMessageDate) : (c.lastMessageDate ?? 0) }))
    .filter((c): c is ConversationSummary => typeof c.id === "string" && typeof c.contactId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(c.contactId));
}

export type GhlTask = { id: string; title: string; dueDate: string | null; owner: string | null; contact: string | null; contactId: string | null };
export type GhlInvoice = { id: string; number: string | null; name: string; contact: string | null; amountDue: number; currency: string; dueDate: string | null; status: string };

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
const fullName = (v: unknown) => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return text([o.firstName, o.lastName].filter((x) => typeof x === "string").join(" ")) ?? text(o.name);
};

/**
 * Open tasks across the clinic's GoHighLevel account, for the admin overview: title, who owns it, its
 * due date and the contact. Needs the token's tasks read access; throws a GhlError if it is missing.
 */
export async function openTasks(): Promise<GhlTask[]> {
  const env = getGhlEnv();
  const result = await call<{ tasks?: Record<string, unknown>[] }>(`/locations/${env.GHL_LOCATION_ID}/tasks/search`, { completed: false, limit: 100 });
  return (result.tasks ?? [])
    .map((t) => ({
      id: text(t.id) ?? text(t._id) ?? "",
      title: text(t.title) ?? "Task",
      dueDate: text(t.dueDate),
      owner: fullName(t.assignedToUserDetails) ?? null,
      contact: fullName(t.contactDetails) ?? null,
      contactId: text(t.contactId),
    }))
    .filter((t) => t.id);
}

/**
 * Invoices still owed across the clinic's GoHighLevel account, for the admin overview. Needs the
 * token's invoices read access; throws a GhlError if it is missing.
 */
export async function unpaidInvoices(): Promise<GhlInvoice[]> {
  const env = getGhlEnv();
  const query = new URLSearchParams({ altId: env.GHL_LOCATION_ID, altType: "location", limit: "100", offset: "0" });
  const result = await call<{ invoices?: Record<string, unknown>[] }>(`/invoices/?${query}`, undefined, { method: "GET" });
  return (result.invoices ?? [])
    .map((i) => ({
      id: text(i._id) ?? text(i.id) ?? "",
      number: text(i.invoiceNumber),
      name: text(i.name) ?? "Invoice",
      contact: fullName(i.contactDetails),
      amountDue: typeof i.amountDue === "number" ? i.amountDue : Number(i.amountDue ?? i.total ?? 0) || 0,
      currency: text(i.currency) ?? "GBP",
      dueDate: text(i.dueDate),
      status: text(i.status) ?? "",
    }))
    .filter((i) => i.id && i.amountDue > 0 && !["paid", "void", "draft"].includes(i.status));
}

const CONTACT_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** Adds a note to a contact and returns its id. */
export async function addContactNote(contactId: string, body: string): Promise<string> {
  if (!CONTACT_ID.test(contactId)) throw new GhlError("Not a contact id", 400);
  const result = await call<{ note?: { id?: string } }>(`/contacts/${contactId}/notes`, { body });
  if (!result.note?.id) throw new GhlError("GoHighLevel returned no note id", 502);
  return result.note.id;
}

/** Replaces the text of a note Clinic Hub added earlier. Throws GhlError 404 if it was deleted in GoHighLevel. */
export async function updateContactNote(contactId: string, noteId: string, body: string): Promise<void> {
  if (!CONTACT_ID.test(contactId) || !CONTACT_ID.test(noteId)) throw new GhlError("Not a contact or note id", 400);
  await call(`/contacts/${contactId}/notes/${noteId}`, { body }, { method: "PUT" });
}

/** Removes a note Clinic Hub added, from a contact it no longer belongs on. */
export async function deleteContactNote(contactId: string, noteId: string): Promise<void> {
  if (!CONTACT_ID.test(contactId) || !CONTACT_ID.test(noteId)) throw new GhlError("Not a contact or note id", 400);
  await call(`/contacts/${contactId}/notes/${noteId}`, undefined, { method: "DELETE" });
}

/**
 * Adds tags to a contact, keeping the tags it has. A tag can start a GoHighLevel workflow, so callers add
 * only tags that say what happened (for example a purchase), never clinical detail.
 */
export async function addContactTags(contactId: string, tags: string[]): Promise<void> {
  if (!CONTACT_ID.test(contactId)) throw new GhlError("Not a contact id", 400);
  if (!tags.length || tags.some((t) => !/^[a-z0-9-]{1,60}$/.test(t))) throw new GhlError("Not a tag", 400);
  await call(`/contacts/${contactId}/tags`, { tags });
}

/** Adds an open task to a contact, due at the given time. Returns its id. */
export async function addContactTask(contactId: string, task: { title: string; dueDate: string }): Promise<string> {
  if (!CONTACT_ID.test(contactId)) throw new GhlError("Not a contact id", 400);
  const result = await call<{ task?: { id?: string } }>(`/contacts/${contactId}/tasks`, { title: task.title, dueDate: task.dueDate, completed: false });
  return result.task?.id ?? "";
}

export type GhlNewContact = { id: string; name: string; addedAt: string; source: string | null; tags: string[] };

/**
 * Contacts added to GoHighLevel since a time, newest first, up to 300: website forms, calls, WhatsApp and
 * anyone the team added. Only the name, when, where from and tags are kept; no message or form content.
 * Throws a GhlError if the token cannot search contacts.
 */
export async function contactsAddedSince(since: Date): Promise<GhlNewContact[]> {
  const env = getGhlEnv();
  const out: GhlNewContact[] = [];
  for (let page = 1; page <= 3; page += 1) {
    const result = await call<{ contacts?: Record<string, unknown>[] }>("/contacts/search", {
      locationId: env.GHL_LOCATION_ID,
      page,
      pageLimit: 100,
      sort: [{ field: "dateAdded", direction: "desc" }],
    });
    const batch = result.contacts ?? [];
    let older = false;
    for (const c of batch) {
      const id = text(c.id);
      const addedAt = text(c.dateAdded);
      if (!id || !CONTACT_ID.test(id) || !addedAt || Number.isNaN(Date.parse(addedAt))) continue;
      if (Date.parse(addedAt) < since.getTime()) {
        older = true;
        continue;
      }
      const name = text([c.firstName, c.lastName].filter((x) => typeof x === "string").join(" ")) ?? text(c.contactName) ?? text(c.email) ?? text(c.phone) ?? "Unnamed contact";
      const tags = Array.isArray(c.tags) ? c.tags.filter((t): t is string => typeof t === "string").map((t) => t.toLowerCase()) : [];
      out.push({ id, name, addedAt, source: text(c.source), tags });
    }
    if (older || batch.length < 100) break;
  }
  return out;
}

export type GhlDirectoryContact = { id: string; name: string; organisation: string | null; email: string | null; phone: string | null; tags: string[] };

/**
 * Contacts carrying one tag (such as "pharmacy"), for the clinic's address book. Up to 500 a tag; the
 * caller decides which tags count. Throws a GhlError if the token cannot search contacts.
 */
export async function contactsWithTag(tag: string): Promise<GhlDirectoryContact[]> {
  const env = getGhlEnv();
  const out: GhlDirectoryContact[] = [];
  for (let page = 1; page <= 5; page += 1) {
    const result = await call<{ contacts?: Record<string, unknown>[]; total?: number }>("/contacts/search", {
      locationId: env.GHL_LOCATION_ID,
      page,
      pageLimit: 100,
      filters: [{ field: "tags", operator: "contains", value: tag }],
    });
    const batch = result.contacts ?? [];
    for (const c of batch) {
      const id = text(c.id);
      if (!id || !CONTACT_ID.test(id)) continue;
      const tags = Array.isArray(c.tags) ? c.tags.filter((t): t is string => typeof t === "string").map((t) => t.toLowerCase()) : [];
      if (!tags.includes(tag.toLowerCase())) continue;
      const name = text([c.firstName, c.lastName].filter((x) => typeof x === "string").join(" ")) ?? text(c.contactName) ?? text(c.companyName);
      if (!name) continue;
      out.push({ id, name, organisation: text(c.companyName), email: text(c.email), phone: text(c.phone), tags });
    }
    if (batch.length < 100) break;
  }
  return out;
}

/**
 * Creates a professional contact with its tag and returns the GoHighLevel id. Create only, never
 * upsert: an existing contact (perhaps a patient's) is never renamed or tagged (S-484).
 */
export async function createDirectoryContact(details: { name: string; organisation: string | null; email: string | null; phone: string | null; tag: string }): Promise<string> {
  const env = getGhlEnv();
  const result = await call<{ contact?: { id?: string } }>("/contacts/", {
    locationId: env.GHL_LOCATION_ID,
    name: details.name,
    ...(details.organisation ? { companyName: details.organisation } : {}),
    ...(details.email ? { email: details.email } : {}),
    ...(details.phone ? { phone: details.phone } : {}),
    tags: [details.tag],
  });
  if (!result.contact?.id) throw new GhlError("GoHighLevel returned no contact id", 502);
  return result.contact.id;
}
