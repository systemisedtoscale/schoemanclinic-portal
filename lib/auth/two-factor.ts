import "server-only";

import type { User } from "@supabase/supabase-js";

import { pendingClient } from "@/lib/supabase/pending";
import type { createClient } from "@/lib/supabase/server";

/**
 * Where a team member stands with two-factor sign-in:
 * "ok" (nothing to do), "code" (an app is set up and this session has not passed it) or
 * "set-up" (the clinic requires an app and this person has none).
 */
export type TwoFactorState = "ok" | "code" | "set-up";

/** The clinic's rule, kept in the database so it also holds there. An error reads as not required: the database still decides. */
async function isTwoFactorRequired(): Promise<boolean> {
  const { data, error } = await (await pendingClient()).rpc("staff_two_factor_required");
  return !error && data === true;
}

/** `user` must come from auth.getUser(), so the factors are the server's and not the cookie's. */
export async function twoFactorState(supabase: Awaited<ReturnType<typeof createClient>>, user: User): Promise<TwoFactorState> {
  const hasApp = (user.factors ?? []).some((factor) => factor.status === "verified");
  if (!hasApp) return (await isTwoFactorRequired()) ? "set-up" : "ok";
  const { data } = await supabase.auth.getClaims();
  return data?.claims.aal === "aal2" ? "ok" : "code";
}
