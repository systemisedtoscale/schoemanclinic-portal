"use client";

import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/** Shows that the form is being sent, for forms with no state of their own. */
export function SubmitButton({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" loading={pending}>
      {children}
    </Button>
  );
}
