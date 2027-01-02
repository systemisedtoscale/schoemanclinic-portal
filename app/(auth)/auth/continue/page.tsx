import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthHeading } from "@/components/auth/form-parts";
import { SubmitButton } from "@/components/auth/submit-button";
import { confirmEmailLink } from "@/lib/auth/email-link-actions";
import { readEmailLink } from "@/lib/auth/email-link";

export const metadata: Metadata = {
  title: "Continue · The Schoeman Clinic",
  robots: { index: false, follow: false },
};

/** Reached from an emailed link. It only reads: the button uses the link. */
export default async function ContinuePage() {
  const link = await readEmailLink();
  if (!link) redirect("/login?error=link");

  const recovery = link.type === "recovery";
  return (
    <>
      <AuthHeading
        title={recovery ? "Reset your password" : "Confirm your email address"}
        description={
          recovery
            ? "Continue only if you asked to reset your password. The link works once."
            : "Continue only if you asked for this email. The link works once."
        }
      />
      <form action={confirmEmailLink} className="flex flex-col">
        <SubmitButton>Continue</SubmitButton>
      </form>
      <p className="type-small">
        <Link href="/login" className="text-secondary underline underline-offset-4 hover:text-content">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
