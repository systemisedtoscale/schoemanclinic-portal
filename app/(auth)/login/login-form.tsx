"use client";

import { useActionState, useEffect } from "react";
import Link from "next/link";

import { AuthHeading, Field, FormError } from "@/components/auth/form-parts";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signIn, type AuthFormState } from "@/lib/auth/actions";

const initialState: AuthFormState = {};

export function LoginForm({ initialError, returnPath }: { initialError?: string; returnPath?: string }) {
  // A shared computer: half-written team messages from the last person are not kept past sign-in.
  useEffect(() => {
    try {
      for (const key of Object.keys(window.sessionStorage)) if (key.startsWith("team-messages:draft:")) window.sessionStorage.removeItem(key);
    } catch {
      // Storage blocked: nothing to clear.
    }
  }, []);
  const [state, action, pending] = useActionState(signIn, initialState);

  return (
    <>
      <AuthHeading title="Sign in" description="Accounts are by invitation from the clinic." />
      <form action={action} className="flex flex-col gap-4">
        {returnPath ? <input type="hidden" name="next" value={returnPath} /> : null}
        <Field id="email" label="Email address">
          <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state.email} key={state.email} required autoFocus />
        </Field>
        <Field id="password" label="Password">
          <PasswordInput id="password" name="password" autoComplete="current-password" required />
        </Field>
        <FormError message={state.error ?? initialError} />
        <Button type="submit" loading={pending}>
          Sign in
        </Button>
      </form>
      <p className="type-small">
        <Link href="/forgot-password" className="text-secondary underline underline-offset-4 hover:text-content">
          Forgot your password?
        </Link>
      </p>
    </>
  );
}
