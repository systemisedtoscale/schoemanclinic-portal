"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookmarkX } from "lucide-react";

import { MessageBody } from "@/components/messages/message-body";
import { Button } from "@/components/ui/button";
import type { SavedMessage } from "@/lib/data/messages";
import { formatDate, formatTime } from "@/lib/format";
import { toggleSaved } from "@/lib/messages/actions";

/** The messages a person saved for later, each with a way back to it and off the list. */
function SavedList({ saved, memberNames }: { saved: SavedMessage[]; memberNames: string[] }) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  const remove = (id: string) =>
    startTransition(async () => {
      const result = await toggleSaved(id);
      setError(result.error ?? null);
      if (!result.error) router.refresh();
    });

  return (
    <>
      {error ? (
        <p role="alert" className="type-small mb-3 text-status-danger">
          {error}
        </p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {saved.map(({ message, where }) => (
          <li key={message.id} className="rounded-card border border-surface-border bg-surface-raised px-5 py-4">
            <div className="type-small flex flex-wrap items-baseline gap-x-2 text-content-muted">
              <span className="type-value text-content">{message.authorName}</span>
              <span>in {where}</span>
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
            <div className="mt-2 flex flex-wrap gap-1">
              <Button asChild size="sm" variant="ghost">
                <Link href={`/clinic/messages/${message.channelId}${message.parentId ? `?thread=${message.parentId}` : ""}#message-${message.id}`} prefetch={false}>
                  Go to message
                </Link>
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => remove(message.id)}>
                <BookmarkX aria-hidden />
                Remove from saved
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export { SavedList };
