import { NextResponse, type NextRequest } from "next/server";

import {
  EMAIL_LINK_COOKIE,
  EMAIL_LINK_COOKIE_PATH,
  parseEmailLink,
  safeNext,
} from "@/lib/auth/email-link";
import { startSessionCookies } from "@/lib/auth/session-start";
import { createClient } from "@/lib/supabase/server";

function sendTo(request: NextRequest, pathname: string, search = ""): NextResponse {
  const destination = request.nextUrl.clone();
  destination.pathname = pathname;
  destination.search = search;
  const response = NextResponse.redirect(destination);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

/**
 * The address in a sign-in service email. An emailed token works once, and mail scanners open links
 * before the person does, so opening the link must not use it. This moves the token into a cookie
 * and sends the person to a page whose button uses it.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNext(searchParams.get("next"));

  const link = parseEmailLink({ tokenHash: searchParams.get("token_hash"), type: searchParams.get("type"), next });
  if (link) {
    const response = sendTo(request, "/auth/continue");
    response.cookies.set(EMAIL_LINK_COOKIE, JSON.stringify(link), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: EMAIL_LINK_COOKIE_PATH,
      maxAge: 60 * 60,
    });
    return response;
  }

  // A code works only in the browser that asked for it, so a scanner cannot use it up.
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const { data } = await supabase.auth.getUser();
      // A verified link is a new session: staff limits apply until the kind is known.
      if (data.user) await startSessionCookies(data.user.id, null);
      return sendTo(request, next);
    }
  }

  return sendTo(request, "/login", "?error=link");
}
