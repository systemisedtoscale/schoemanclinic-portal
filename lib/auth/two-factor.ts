import "server-only";

import type { User } from "@supabase/supabase-js";

import type { createClient } from "@/lib/supabase/server";

/**
 * Where a team member stands with two-factor sign-in:
 * "ok" (nothing to do), "code" (an app is set up and this session has not passed it) or
 * "set-up" (the clinic requires an app and this person has none).
 */
export type TwoFactorState = "ok" | "code" | "set-up";

/** STAFF_TWO_FACTOR_REQUIRED=true makes every team member set up an app before using the clinic area. */
export function isTwoFactorRequired(): boolean {
  return process.env.STAFF_TWO_FACTOR_REQUIRED === "true";
}

/** `user` must come from auth.getUser(), so the factors are the server's and not the cookie's. */
export async function twoFactorState(supabase: Awaited<ReturnType<typeof createClient>>, user: User): Promise<TwoFactorState> {
  const hasApp = (user.factors ?? []).some((factor) => factor.status === "verified");
  if (!hasApp) return isTwoFactorRequired() ? "set-up" : "ok";
  const { data } = await supabase.auth.getClaims();
  return data?.claims.aal === "aal2" ? "ok" : "code";
}
