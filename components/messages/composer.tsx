"use client";

import * as React from "react";
import { Paperclip, SendHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ChatPerson } from "@/lib/data/messages";
import { postMessage, type MessageFormState } from "@/lib/messages/actions";
import { EVERYONE_MENTION, MAX_FILES_PER_MESSAGE, MAX_MESSAGE_LENGTH } from "@/lib/messages/constants";
import { cn } from "@/lib/utils";

type Draft = { body: string; mentioned: ChatPerson[] };

/** A suggestion that mentions everyone in the conversation rather than one person. */
const EVERYONE: ChatPerson = { id: "everyone", name: "channel" };

function draftKey(channelId: string, parentId?: string): string {
  return `team-messages:draft:${channelId}${parentId ? `:${parentId}` : ""}`;
}

/** The unsent text of a conversation (or thread), kept in this browser only. */
function readDraft(key: string): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { body, mentioned } = parsed as { body?: unknown; mentioned?: unknown };
    if (typeof body !== "string") return null;
    const people = Array.isArray(mentioned)
      ? mentioned.filter((p): p is ChatPerson => !!p && typeof p === "object" && typeof (p as ChatPerson).id === "string" && typeof (p as ChatPerson).name === "string")
      : [];
    return { body: body.slice(0, MAX_MESSAGE_LENGTH), mentioned: people };
  } catch {
    return null;
  }
}

function subscribeNothing() {
  return () => {};
}

function writeDraft(key: string, draft: Draft) {
  try {
    if (draft.body.trim()) window.sessionStorage.setItem(key, JSON.stringify(draft));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Private browsing or full storage: the draft is simply not kept.
  }
}

/**
 * Writing a message: Enter sends, Shift and Enter starts a new line. Typing @ offers the people in
 * the conversation, and @channel for everyone in it; a chosen name is sent as a mention, which tells
 * them in the bell. What is written but not sent is kept in this browser until it is sent.
 */
function Composer({
  channelId,
  parentId,
  members,
  meId,
  placeholder,
  onSent,
}: {
  channelId: string;
  parentId?: string;
  members: ChatPerson[];
  meId: string;
  placeholder: string;
  onSent: () => void;
}) {
  const [state, action, pending] = React.useActionState<MessageFormState, FormData>(postMessage, {});
  const key = draftKey(channelId, parentId);
  // The kept draft is read only once in the browser, so the page drawn on the server and the first
  // render in the browser match. Each conversation and thread has its own composer, keyed by it.
  const inBrowser = React.useSyncExternalStore(subscribeNothing, () => true, () => false);
  const stored = React.useMemo(() => (inBrowser ? readDraft(key) : null), [inBrowser, key]);
  const [typed, setTyped] = React.useState<Draft | null>(null);
  const body = typed?.body ?? stored?.body ?? "";
  const mentioned = typed?.mentioned ?? stored?.mentioned ?? [];
  const [files, setFiles] = React.useState<File[]>([]);
  const [query, setQuery] = React.useState<string | null>(null);
  const [highlight, setHighlight] = React.useState(0);
  const formRef = React.useRef<HTMLFormElement>(null);
  const textRef = React.useRef<HTMLTextAreaElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const lastSent = React.useRef<number | undefined>(undefined);
  const hintId = React.useId();

  React.useEffect(() => {
    if (state.sentAt && state.sentAt !== lastSent.current) {
      lastSent.current = state.sentAt;
      setTyped({ body: "", mentioned: [] });
      setFiles([]);
      writeDraft(key, { body: "", mentioned: [] });
      onSent();
      textRef.current?.focus();
    }
  }, [state.sentAt, onSent, key]);

  const others = members.filter((m) => m.id !== meId);
  const needle = query?.toLowerCase() ?? "";
  const suggestions =
    query === null
      ? []
      : [
          ...others.filter((m) => m.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(needle)) || m.name.toLowerCase().startsWith(needle)).slice(0, 6),
          ...(others.length > 0 && ("channel".startsWith(needle) || "everyone".startsWith(needle)) ? [EVERYONE] : []),
        ];

  const updateQuery = (value: string, caret: number) => {
    const match = /(^|\s)@([A-Za-z'-]{0,30})$/.exec(value.slice(0, caret));
    setQuery(match ? (match[2] ?? "") : null);
    setHighlight(0);
  };

  const choose = (person: ChatPerson) => {
    const el = textRef.current;
    const caret = el?.selectionStart ?? body.length;
    const before = body.slice(0, caret).replace(/@([A-Za-z'-]{0,30})$/, `@${person.name} `);
    const next = before + body.slice(caret);
    const list = person === EVERYONE || mentioned.some((p) => p.id === person.id) ? mentioned : [...mentioned, person];
    setTyped({ body: next, mentioned: list });
    writeDraft(key, { body: next, mentioned: list });
    setQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };

  // One message carries up to 10 MB of files in all, the most a form can send.
  const tooBig = files.reduce((sum, f) => sum + f.size, 0) > 10 * 1024 * 1024;

  // Only names still in the text count as mentions.
  const mentionIds = mentioned.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id);

  return (
    <form
      ref={formRef}
      action={(formData) => {
        formData.delete("files");
        for (const file of files) formData.append("files", file);
        action(formData);
      }}
      className="relative rounded-card border border-surface-border bg-surface-raised focus-within:border-secondary-border"
    >
      <input type="hidden" name="channel" value={channelId} />
      {parentId ? <input type="hidden" name="parent" value={parentId} /> : null}
      {mentionIds.map((id) => (
        <input key={id} type="hidden" name="mentions" value={id} />
      ))}

      {suggestions.length > 0 ? (
        <ul role="listbox" aria-label="People to mention" className="absolute bottom-full left-2 mb-1 w-64 overflow-hidden rounded-card border border-surface-border bg-surface-raised py-1">
          {suggestions.map((person, index) => (
            <li key={person.id} role="option" aria-selected={index === highlight}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(person)}
                className={cn("type-table w-full px-3 py-1.5 text-left text-content", index === highlight ? "bg-surface-selected" : "hover:bg-surface-sunken")}
              >
                {person === EVERYONE ? (
                  <>
                    {EVERYONE_MENTION}
                    <span className="type-small block text-content-muted">Everyone in this conversation</span>
                  </>
                ) : (
                  person.name
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {files.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5 px-3 pt-2">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`} className="type-small inline-flex items-center gap-1 rounded-pill bg-surface-sunken py-0.5 pr-1 pl-2.5 text-content">
              <span className="max-w-48 truncate">{file.name}</span>
              <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((list) => list.filter((_, i) => i !== index))} className="grid size-5 place-items-center text-content-muted hover:text-content">
                <X aria-hidden className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {/* One line that grows as you write: attach, the text, send. */}
      <div className="flex items-end gap-1 p-1.5">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="application/pdf,image/png,image/jpeg"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const chosen = Array.from(e.target.files ?? []);
            setFiles((list) => [...list, ...chosen].slice(0, MAX_FILES_PER_MESSAGE));
            e.target.value = "";
          }}
        />
        <Button type="button" size="icon" variant="ghost" aria-label="Attach a PDF or image" className="size-control-sm shrink-0" onClick={() => fileRef.current?.click()}>
          <Paperclip aria-hidden />
        </Button>
        <textarea
          ref={textRef}
          name="body"
          aria-label={placeholder}
          aria-describedby={hintId}
          placeholder={placeholder}
          value={body}
          maxLength={MAX_MESSAGE_LENGTH}
          rows={1}
          onChange={(e) => {
            setTyped({ body: e.target.value, mentioned });
            writeDraft(key, { body: e.target.value, mentioned });
            updateQuery(e.target.value, e.target.selectionStart);
          }}
          onKeyDown={(e) => {
            if (suggestions.length > 0) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setHighlight((h) => (h + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                const person = suggestions[highlight];
                if (person) choose(person);
                return;
              }
              if (e.key === "Escape") {
                setQuery(null);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!pending && !tooBig && (body.trim() || files.length > 0)) formRef.current?.requestSubmit();
            }
          }}
          className="type-body block field-sizing-content max-h-48 min-h-control-sm flex-1 resize-none bg-transparent px-1.5 py-1.5 text-content placeholder:text-content-muted"
        />
        <Button type="submit" size="icon" aria-label={pending ? "Sending" : "Send"} className="size-control-sm shrink-0" disabled={pending || tooBig || (!body.trim() && files.length === 0)}>
          <SendHorizontal aria-hidden />
        </Button>
      </div>
      <p id={hintId} className="type-small flex flex-wrap gap-x-3 px-3.5 pb-1.5 text-content-muted">
        <span className="sr-only">Enter sends. Shift and Enter starts a new line. Type @ to mention someone, or @channel for everyone. Formatting:</span>
        <span>
          <strong className="font-semibold">**bold**</strong>
        </span>
        <span>
          <em>_italic_</em>
        </span>
        <span className="font-mono">`code`</span>
        <span className="font-mono">```block```</span>
        <span>&gt; quote</span>
        <span>- list</span>
        <span className="hidden phone:inline">@channel for everyone</span>
      </p>
      {tooBig || state.error ? (
        <p role="alert" className="type-small px-3.5 pb-2 text-status-danger">
          {tooBig ? "The files come to more than 10 MB. Send them in more than one message." : state.error}
        </p>
      ) : null}
    </form>
  );
}

export { Composer };
