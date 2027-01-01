"use client";

import Link from "next/link";
import { useActionState } from "react";

import { AuthHeading, Field, FormError } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signOut } from "@/lib/auth/actions";
import { checkTwoFactorCode, startTwoFactorSetUp, type TwoFactorFormState } from "@/lib/auth/two-factor-actions";

const initial: TwoFactorFormState = {};

function CodeField({ focus = false }: { focus?: boolean }) {
  return (
    <Field id="code" label="Six-digit code">
      <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus={focus} />
    </Field>
  );
}

function SignOutLink() {
  return (
    <form action={signOut}>
      <Button type="submit" variant="ghost" size="sm">
        Sign out
      </Button>
    </form>
  );
}

export function TwoFactorCodeForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(checkTwoFactorCode, initial);
  return (
    <>
      <AuthHeading title="Enter your code" description="Open the authenticator app on your phone and enter the code for Clinic Hub." />
      <form action={action} className="flex flex-col gap-4">
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <CodeField focus />
        <FormError message={state.error} />
        <Button type="submit" loading={pending}>
          Continue
        </Button>
      </form>
      <p className="type-small text-content-muted">Lost or changed your phone? Ask an admin to reset your two-factor sign-in.</p>
      <SignOutLink />
    </>
  );
}

export function TwoFactorSetUp({ required }: { required: boolean }) {
  const [started, start, starting] = useActionState(startTwoFactorSetUp, initial);
  const [checked, check, checking] = useActionState(checkTwoFactorCode, initial);

  if (!started.setUp) {
    return (
      <>
        <AuthHeading
          title="Set up two-factor sign-in"
          description="After your password, you will enter a code from an app on your phone. A stolen password is then not enough to open patient records."
        />
        <p className="type-body">First, install an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
        <form action={start} className="flex flex-col gap-4">
          <FormError message={started.error} />
          <Button type="submit" loading={starting}>
            I have an app
          </Button>
        </form>
        {required ? (
          <SignOutLink />
        ) : (
          <Button asChild variant="ghost" size="sm">
            <Link href="/clinic">Not now</Link>
          </Button>
        )}
      </>
    );
  }

  return (
    <>
      <AuthHeading title="Scan the code" description="In your app, add an account and scan this picture. Then enter the six numbers it shows." />
      {/* Made by the sign-in service for this person only, and never stored by Clinic Hub. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={started.setUp.qrCode} alt="Picture to scan with your authenticator app" width={200} height={200} className="self-center" />
      <div className="flex flex-col gap-1">
        <p className="type-small text-content-muted">Cannot scan it? Type this key into the app:</p>
        <code className="type-small font-mono break-all tracking-code">{started.setUp.secret}</code>
      </div>
      <form action={check} className="flex flex-col gap-4">
        <CodeField />
        <FormError message={checked.error} />
        <Button type="submit" loading={checking}>
          Turn on
        </Button>
      </form>
    </>
  );
}
