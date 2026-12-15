import "server-only";

import { isGhlConfigured } from "@/lib/env";
import { contactsWithTag } from "@/lib/ghl/client";
import { CONTACT_TAGS, type ContactKind } from "@/lib/contacts/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * Copies the clinic's professional contacts from GoHighLevel: everyone tagged pharmacy, specialist,
 * doctor, gp or lab. Matched on the GoHighLevel id, so a rerun changes only what changed there. A
 * contact tagged as a patient is never copied. Never throws; returns how many were saved.
 */
export async function syncGhlContacts(budgetMs = 15_000): Promise<number> {
  if (!isGhlConfigured()) return 0;
  const deadline = Date.now() + budgetMs;
  const admin = pendingAdmin(createAdminClient());
  let saved = 0;
  for (const [kind, tag] of Object.entries(CONTACT_TAGS) as [ContactKind, string][]) {
    if (Date.now() > deadline) break;
    try {
      for (const c of await contactsWithTag(tag)) {
        if (c.tags.includes("patient")) continue;
        const { error } = await admin.rpc("save_ghl_contact", {
          _ghl_id: c.id,
          _kind: kind,
          _name: c.name,
          _organisation: c.organisation ?? "",
          _email: c.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email) ? c.email : "",
          _phone: c.phone ?? "",
        });
        if (!error) saved += 1;
      }
    } catch {
      console.error(`GoHighLevel contacts tagged ${tag} could not be read.`);
    }
  }
  return saved;
}
