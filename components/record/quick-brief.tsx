import { formatDate } from "@/lib/format";

export type Brief = {
  lastNote: { title: string; signedAt: string; author: string; lines: string[] } | null;
  /** What has happened since the last signed note (or ever, when there is none). */
  changes: { text: string; items?: string[]; more?: { href: string; label: string } }[];
};

/** Names listed under a change before the rest become a count. */
const LISTED = 6;

/**
 * The top of the record, as in Dr Schoeman's prototype: the last signed note in brief, and what has
 * changed since. Read from what the page already loaded, through the person's own session.
 */
export function QuickBrief({ brief }: { brief: Brief }) {
  return (
    <section aria-labelledby="quick-brief" className="mb-14 grid gap-8 rounded-card border border-surface-border bg-surface-raised p-6 md:grid-cols-2 md:gap-0">
      <div className="flex min-w-0 flex-col gap-3 md:pr-8">
        <h2 id="quick-brief" className="type-eyebrow text-content-muted">
          Quick brief
        </h2>
        {brief.lastNote ? (
          <>
            <p className="type-card-title">{brief.lastNote.title}</p>
            <p className="type-small text-content-muted">
              Signed {formatDate(brief.lastNote.signedAt)} by {brief.lastNote.author}
            </p>
            <div className="type-body mt-1 flex flex-col gap-2.5 break-words">
              {brief.lastNote.lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
            <a href="#notes" className="type-small">
              Read the note
            </a>
          </>
        ) : (
          <p className="type-body text-content-muted">No signed note yet.</p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-4 border-t border-surface-border pt-8 md:border-t-0 md:border-l md:pt-0 md:pl-8">
        <h3 className="type-eyebrow text-content-muted">{brief.lastNote ? "Since that note, and now" : "On the record"}</h3>
        {brief.changes.length ? (
          <ul className="type-body flex flex-col divide-y divide-surface-border">
            {brief.changes.map(({ text, items, more }) => (
              <li key={text} className="py-3 break-words first:pt-0 last:pb-0">
                {text}
                {items?.length ? (
                  <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
                    {items.slice(0, LISTED).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                    {items.length > LISTED ? (
                      <li className="text-content-muted">
                        and {items.length - LISTED} more{more ? <>, under <a href={more.href}>{more.label}</a></> : null}
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-body text-content-muted">Nothing new.</p>
        )}
      </div>
    </section>
  );
}
