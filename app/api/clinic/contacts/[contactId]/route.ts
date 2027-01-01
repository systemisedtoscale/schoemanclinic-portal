import { type NextRequest } from "next/server";

import { getContactMessages } from "@/lib/data/patient-messages";
import { json, staffFromOwnPage } from "@/lib/http/clinic-route";
import { syncContact } from "@/lib/patient-messages/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingClient } from "@/lib/supabase/pending";

/**
 * The open conversation with a GoHighLevel contact who is not linked to a patient, as it is now:
 * fetched from GoHighLevel if it has not been in the last few seconds, then read back through the
 * person's session (PAs and admins only, by row-level security).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ contactId: string }> }) {
  const user = await staffFromOwnPage(request);
  if (!("id" in user)) return user;
  const { contactId } = await params;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(contactId)) return json({ messages: null }, 400);
  if (!user.roles.some((r) => r === "pa" || r === "admin")) return json({ messages: null }, 403);
  // Not found unless this person can read a message, and nothing is fetched or marked as read before that.
  const supabase = await pendingClient();
  const { data: readable, error } = await supabase.from("patient_messages").select("id").eq("ghl_contact_id", contactId).limit(1);
  if (error) return json({ messages: null }, 500);
  if (!readable.length) return json({ messages: null }, 404);
  // A patient's contact is read on their record, not here.
  const { data: patient } = await createAdminClient().from("patient_profiles").select("id").eq("ghl_contact_id", contactId).maybeSingle();
  if (patient) return json({ messages: null }, 409);
  // syncContact itself skips a contact fetched in the last few seconds.
  await syncContact(contactId).catch(() => null);
  // Open means read, as for a patient's conversation.
  await supabase.rpc("mark_contact_messages_read", { _contact: contactId });
  try {
    return json({ messages: (await getContactMessages(contactId)).messages });
  } catch {
    return json({ messages: null }, 500);
  }
}
