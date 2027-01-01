"use client";

import * as React from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type FormState = { error?: string; saved?: string };

type FormDialogProps = Pick<React.ComponentProps<typeof Button>, "variant" | "size"> & {
  /** The button that opens it. */
  label: string;
  /** Says which row the button is for, where several look the same. */
  ariaLabel?: string;
  title: string;
  description?: string;
  submitLabel: string;
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
};

/** A button that opens a short form. It closes once saved; an error keeps it open with what was typed. */
function FormDialog({ label, ariaLabel, title, description, submitLabel, action, children, variant = "outline", size = "sm" }: FormDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [state, submit, pending] = React.useActionState(async (previous: FormState, formData: FormData) => {
    const next = await action(previous, formData);
    if (!next.error) setOpen(false);
    return next;
  }, {} as FormState);

  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" variant={variant} size={size} aria-label={ariaLabel} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open || !state.saved ? null : <FormMessage state={{ saved: state.saved }} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              // Sent by hand, so a refused form keeps what was typed.
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              React.startTransition(() => submit(formData));
            }}
          >
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{description ?? "Nothing is sent to the patient."}</DialogDescription>
            </DialogHeader>
            {children}
            {state.error ? <FormMessage state={{ error: state.error }} /> : null}
            <DialogFooter>
              <Button type="submit" variant={variant === "destructive" ? "destructive" : "primary"} loading={pending}>
                {submitLabel}
              </Button>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Go back
                </Button>
              </DialogClose>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export { FormDialog };
