import "server-only";

import type { EmailOtpType } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { z } from "zod";

/** Holds an emailed link's token between opening the link and pressing the button. */
export const EMAIL_LINK_COOKIE = "ch_email_link";
/** Covers /auth/confirm, which sets it, and /auth/continue, which reads it. */
export const EMAIL_LINK_COOKIE_PATH = "/auth";

const OTP_TYPES = ["recovery", "invite", "email", "email_change"] as const satisfies readonly EmailOtpType[];
const ALLOWED_NEXT = ["/update-password", "/portal", "/clinic", "/"] as const;

const emailLinkSchema = z.object({
  tokenHash: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),
  type: z.enum(OTP_TYPES),
  next: z.enum(ALLOWED_NEXT),
});

export type EmailLink = z.infer<typeof emailLinkSchema>;

/** `next` is checked against a list, so a link cannot redirect off-site. */
export function safeNext(value: string | null): EmailLink["next"] {
  return ALLOWED_NEXT.find((path) => path === value) ?? "/";
}

export function parseEmailLink(value: unknown): EmailLink | null {
  const parsed = emailLinkSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function readEmailLink(): Promise<EmailLink | null> {
  const value = (await cookies()).get(EMAIL_LINK_COOKIE)?.value;
  if (!value) return null;
  try {
    return parseEmailLink(JSON.parse(value));
  } catch {
    return null;
  }
}
