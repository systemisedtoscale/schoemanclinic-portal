"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { EMAIL_LINK_COOKIE, EMAIL_LINK_COOKIE_PATH, readEmailLink } from "@/lib/auth/email-link";
import { startSessionCookies } from "@/lib/auth/session-start";
import { createClient } from "@/lib/supabase/server";

/** Uses the emailed token, once, when the person presses the button. */
export async function confirmEmailLink(): Promise<void> {
  const link = await readEmailLink();
  (await cookies()).set(EMAIL_LINK_COOKIE, "", { path: EMAIL_LINK_COOKIE_PATH, maxAge: 0 });
  if (!link) redirect("/login?error=link");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ type: link.type, token_hash: link.tokenHash });
  if (error) {
    console.error(`Emailed link failed: ${error.status ?? "no status"} ${error.code ?? "no code"}.`);
    redirect("/login?error=link");
  }

  // A verified link is a new session: staff limits apply until the kind is known. The first half of
  // an email change gives no session, so it must not restart the clock on an older one.
  if (data.session) await startSessionCookies(data.session.user.id, null);
  redirect(link.next);
}
