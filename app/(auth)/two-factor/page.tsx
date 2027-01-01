import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentUser, homePathFor } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

import { TwoFactorCodeForm, TwoFactorSetUp } from "./two-factor-forms";

export const metadata: Metadata = { title: "Two-factor sign-in · The Schoeman Clinic" };

/** The second step at sign-in for the team: enter the app's code, or set the app up the first time. */
export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended) redirect("/login?error=no-access");
  const next = (await searchParams).next === "/update-password" ? "/update-password" : undefined;
  if (user.twoFactor === "code") return <TwoFactorCodeForm next={next} />;
  if (user.twoFactor === "set-up") return <TwoFactorSetUp required />;

  // Nothing is due. A team member with no app yet may still choose to set one up, from their profile.
  const { data } = await (await createClient()).auth.getUser();
  const hasApp = (data.user?.factors ?? []).some((factor) => factor.status === "verified");
  if (!user.isStaff || hasApp) redirect(homePathFor(user) ?? "/login");
  return <TwoFactorSetUp required={false} />;
}
