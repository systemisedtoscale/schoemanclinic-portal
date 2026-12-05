"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pin, PinOff } from "lucide-react";

import { MessageBody } from "@/components/messages/message-body";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { PinnedMessage } from "@/lib/data/messages";
import { formatDate, formatTime } from "@/lib/format";
import { togglePin } from "@/lib/messages/actions";

/** The messages pinned in a conversation, opened from its header. Any member can unpin one. */
function PinnedDialog({ pins, memberNames, canUnpin }: { pins: PinnedMessage[]; memberNames: string[]; canUnpin: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  const unpin = (id: string) =>
    startTransition(async () => {
      const result = await togglePin(id);
      setError(result.error ?? null);
      if (!result.error) router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <Pin aria-hidden />
          {pins.length}
          <span className="sr-only">{pins.length === 1 ? " pinned message" : " pinned messages"}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Pinned messages</DialogTitle>
          <DialogDescription>Messages the members of this conversation want to keep to hand. Pin one from its menu.</DialogDescription>
        </DialogHeader>
        {pins.length === 0 ? <p className="type-small text-content-muted">Nothing is pinned yet.</p> : null}
        <ul className="flex max-h-[60dvh] flex-col gap-3 overflow-y-auto">
          {pins.map(({ message, pinnedAt, pinnedBy }) => (
            <li key={message.id} className="rounded-card border border-surface-border bg-surface-raised px-4 py-3">
              <div className="type-small flex flex-wrap items-baseline gap-x-2 text-content-muted">
                <span className="type-value text-content">{message.authorName}</span>
                <span>
                  {formatDate(message.createdAt)}, {formatTime(message.createdAt)}
                </span>
              </div>
              <MessageBody body={message.body} memberNames={memberNames} patientLinks={message.patientLinks} className="mt-1" />
              {message.files.length > 0 ? (
                <p className="type-small mt-1 text-content-muted">
                  {message.files.length} {message.files.length === 1 ? "file" : "files"}
                </p>
              ) : null}
              <div className="type-small mt-2 flex flex-wrap items-center justify-between gap-2 text-content-muted">
                <span>
                  Pinned by {pinnedBy}, {formatDate(pinnedAt)}
                </span>
                <span className="flex items-center gap-1">
                  <Button asChild size="sm" variant="ghost">
                    <Link
                      href={`/clinic/messages/${message.channelId}${message.parentId ? `?thread=${message.parentId}` : ""}#message-${message.id}`}
                      prefetch={false}
                      onClick={() => setOpen(false)}
                    >
                      Go to message
                    </Link>
                  </Button>
                  {canUnpin ? (
                    <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => unpin(message.id)}>
                      <PinOff aria-hidden />
                      Unpin
                    </Button>
                  ) : null}
                </span>
              </div>
            </li>
          ))}
        </ul>
        {error ? (
          <p role="alert" className="type-small text-status-danger">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export { PinnedDialog };
