"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { startSessionCookies } from "@/lib/auth/session-start";
import { allowAuthAttempt } from "@/lib/auth/throttle";
import { createClient } from "@/lib/supabase/server";

export type TwoFactorFormState = { error?: string; setUp?: { factorId: string; qrCode: string; secret: string } };

const TRY_LATER = "Too many attempts. Please wait a few minutes and try again.";
const WRONG_CODE = "That code is not right. Enter the newest code from your app.";
const NOT_READY = "We could not start the set-up. Please try again, or contact the clinic.";

const codeSchema = z.string().transform((value) => value.replace(/\s/g, "")).pipe(z.string().regex(/^\d{6}$/));

/** Makes a new app secret for the signed-in team member. It does nothing until a code confirms it. */
export async function startTwoFactorSetUp(): Promise<TwoFactorFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended) redirect("/login");
  // Someone with an app already must pass it, not replace it.
  if (!user.isStaff && user.twoFactor !== "set-up") return { error: NOT_READY };
  if (!(await allowAuthAttempt("two-factor", user.email))) return { error: TRY_LATER };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const factors = auth.user?.factors ?? [];
  if (factors.some((factor) => factor.status === "verified")) return { error: "An app is already set up on this account." };
  // Left over from a set-up that was never finished.
  for (const factor of factors) await supabase.auth.mfa.unenroll({ factorId: factor.id });

  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Clinic Hub", friendlyName: "Authenticator app" });
  if (error) {
    console.error(`Two-factor set-up failed: ${error.status ?? "no status"} ${error.code ?? "no code"}.`);
    return { error: NOT_READY };
  }
  return { setUp: { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret } };
}

/** Checks a code, for a first set-up or a sign-in. A right code raises this session to the second step. */
export async function checkTwoFactorCode(state: TwoFactorFormState, formData: FormData): Promise<TwoFactorFormState> {
  const user = await getCurrentUser();
  if (!user || user.isSuspended) redirect("/login");
  if (!user.isStaff && user.twoFactor === "ok") return { error: NOT_READY };
  const code = codeSchema.safeParse(formData.get("code") ?? "");
  if (!code.success) return { ...state, error: "Enter the six numbers from your app." };
  if (!(await allowAuthAttempt("two-factor", user.email))) return { ...state, error: TRY_LATER };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const factors = (auth.user?.factors ?? []).filter((factor) => factor.factor_type === "totp");
  // The person's own factors only, never an id from the form.
  const factor = factors.find((f) => f.status === "verified") ?? factors[0];
  if (!factor) return { error: NOT_READY };

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data });
  if (error) return { ...state, error: error.status === 429 ? TRY_LATER : WRONG_CODE };

  await startSessionCookies(user.id, "staff");
  // A reset password link asks for the code first, then the new password.
  redirect(formData.get("next") === "/update-password" ? "/update-password" : "/clinic");
}
