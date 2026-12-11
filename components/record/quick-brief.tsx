import { formatDate } from "@/lib/format";

export type Brief = {
  lastNote: { title: string; signedAt: string; author: string; excerpt: string } | null;
  /** What has happened since the last signed note (or ever, when there is none). */
  changes: string[];
};

/**
 * The top of the record, as in Dr Schoeman's prototype: the last signed note in brief, and what has
 * changed since. Read from what the page already loaded, through the person's own session.
 */
export function QuickBrief({ brief }: { brief: Brief }) {
  return (
    <section aria-labelledby="quick-brief" className="mb-12 grid gap-4 rounded-card border border-surface-border bg-surface-raised p-5 md:grid-cols-2">
      <div className="flex flex-col gap-2">
        <h2 id="quick-brief" className="type-eyebrow text-content-muted">
          Quick brief
        </h2>
        {brief.lastNote ? (
          <>
            <p className="type-card-title">{brief.lastNote.title}</p>
            <p className="type-small text-content-muted">
              Signed {formatDate(brief.lastNote.signedAt)} by {brief.lastNote.author}
            </p>
            <p className="type-body whitespace-pre-line">{brief.lastNote.excerpt}</p>
            <a href="#notes" className="type-small">
              Read the note
            </a>
          </>
        ) : (
          <p className="type-body text-content-muted">No signed note yet.</p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="type-eyebrow text-content-muted">{brief.lastNote ? "Since that note, and now" : "On the record"}</h3>
        {brief.changes.length ? (
          <ul className="type-body flex list-disc flex-col gap-1 pl-5">
            {brief.changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : (
          <p className="type-body text-content-muted">Nothing new.</p>
        )}
      </div>
    </section>
  );
}
