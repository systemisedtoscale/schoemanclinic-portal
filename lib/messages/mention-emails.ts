import "server-only";

import { sendEmail } from "@/lib/email/send";
import { teamMentionsEmail } from "@/lib/email/templates/app";
import { getSiteUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * Part of the daily job: emails each staff member who has Team messages mentions (their name, or
 * @channel in a conversation they have not muted) unread for over an hour, and not emailed about
 * before. The email says how many and in which conversations, never what was written, and links to
 * /clinic/messages. Each person's newest mention emailed is recorded, so no mention is emailed twice.
 *
 * The service role is used only for the two database functions made for this job: one lists who
 * has mentions waiting, the other records what was emailed (as the system job "mention-emails").
 */
export async function emailUnreadMentions(): Promise<{ emailed: number; failed: number }> {
  const admin = pendingAdmin(createAdminClient());
  const { data, error } = await admin.rpc("chat_mentions_to_email");
  if (error) throw new Error("Could not read the unread mentions.");
  if (data.length === 0) return { emailed: 0, failed: 0 };

  const siteUrl = getSiteUrl();
  let emailed = 0;
  let failed = 0;
  for (const row of data) {
    if (!row.email || row.mentions < 1) continue;
    const firstName = row.full_name.trim().split(/\s+/)[0] || undefined;
    const sent = await sendEmail({
      to: row.email,
      ...teamMentionsEmail({ siteUrl, firstName, count: row.mentions, conversations: row.conversations, messagesUrl: `${siteUrl}/clinic/messages` }),
      // Should recording fail after sending, the next run within a day is not sent twice.
      idempotencyKey: `team-mentions-${row.user_id}-${row.through}`,
    });
    if (!sent.ok) {
      failed += 1;
      continue;
    }
    const recorded = await admin.rpc("record_chat_mention_email", { _user: row.user_id, _through: row.through });
    if (recorded.error) {
      failed += 1;
      continue;
    }
    emailed += 1;
  }
  if (failed > 0) console.error(`Team mention emails: ${failed} not sent or not recorded.`);
  return { emailed, failed };
}
