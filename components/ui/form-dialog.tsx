"use client";

import * as React from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { showSaved } from "@/components/ui/saved-notice";

type FormState = { error?: string; saved?: string };

type FormDialogProps = Pick<React.ComponentProps<typeof Button>, "variant" | "size"> & {
  /** The button that opens it. */
  label: string;
  /** Says which row the button is for, where several look the same. */
  ariaLabel?: string;
  title: string;
  /** What saving does, and whether the patient is told. Always said. */
  description: string;
  submitLabel: string;
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
};

/**
 * A button that opens a short form. It closes once saved and the result shows at the top of the page,
 * because the row or button is often gone by then. An error keeps it open with what was typed.
 */
function FormDialog({ label, ariaLabel, title, description, submitLabel, action, children, variant = "outline", size = "sm" }: FormDialogProps) {
  const [open, setOpen] = React.useState(false);
  // An error belongs to the form it came from, not to one opened afresh.
  const [tried, setTried] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [state, submit, pending] = React.useActionState(async (previous: FormState, formData: FormData) => {
    // Kept from before the wait, so the result never shows on a page the person has moved on to.
    const path = window.location.pathname;
    const next = await action(previous, formData);
    if (next.error) setTried(true);
    else {
      setOpen(false);
      if (next.saved) showSaved(next.saved, path);
    }
    return next;
  }, {} as FormState);

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        ref={trigger}
        type="button"
        variant={variant}
        size={size}
        aria-label={ariaLabel}
        onClick={() => {
          setTried(false);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus();
          }}
        >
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
              <DialogDescription>{description}</DialogDescription>
            </DialogHeader>
            {children}
            {tried && state.error ? <FormMessage state={{ error: state.error }} /> : null}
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
