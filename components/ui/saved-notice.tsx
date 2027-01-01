"use client";

import { CircleCheck } from "lucide-react";
import { usePathname } from "next/navigation";
import * as React from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type Notice = { text: string; path: string };

let current: Notice | null = null;
const listeners = new Set<() => void>();

function publish(next: Notice | null) {
  current = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Shows a result at the top of the page it was sent from, for a form whose own row or button goes once it is saved. */
function showSaved(text: string, path: string) {
  publish({ text, path });
}

/** The latest result. It stays until dismissed or the person goes to another page: it never times out. */
function SavedNotice() {
  const path = usePathname();
  const notice = React.useSyncExternalStore(
    subscribe,
    () => current,
    () => null
  );
  const shown = notice?.path === path ? notice : null;

  React.useEffect(() => () => publish(null), [path]);

  return (
    <div role="status" className={shown ? "sticky top-3 z-30 mb-6" : undefined}>
      {shown ? (
        <Alert variant="success" role="presentation">
          <CircleCheck aria-hidden />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            {shown.text}
            <Button type="button" size="sm" variant="ghost" onClick={() => publish(null)}>
              Dismiss
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

export { SavedNotice, showSaved };
