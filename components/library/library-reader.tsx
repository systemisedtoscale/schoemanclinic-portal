import { Markdown } from "@/components/knowledge-base/markdown";
import { libraryParts, partId, type LibraryPart } from "@/lib/library/parts";
import { cn } from "@/lib/utils";

/** Pasted text keeps its line breaks: Markdown would otherwise run single lines together. */
const withBreaks = (text: string) => text.replace(/(\S)\n(?=\S)/g, "$1  \n");

const HEADING_STYLE: Record<LibraryPart["level"], string> = {
  1: "type-section-title mt-14 border-t border-surface-border pt-8",
  2: "type-card-display mt-10",
  3: "type-card-title mt-8",
};
const INDENT: Record<LibraryPart["level"], string> = { 1: "", 2: "pl-4", 3: "pl-8" };

function ContentsList({ parts }: { parts: LibraryPart[] }) {
  return (
    <ol className="flex flex-col gap-1.5">
      {parts.map((part) => (
        <li key={part.no} className={INDENT[part.level]}>
          <a href={`#${partId(part.no)}`} className="type-table block text-content-muted no-underline hover:text-content hover:underline">
            {part.heading}
          </a>
        </li>
      ))}
    </ol>
  );
}

/**
 * A library document, set for long reading: one column of text, and a contents list beside it (above it on a
 * narrow screen) when the text has headings. View only: it offers no download, export or print.
 */
export function LibraryReader({ body }: { body: string }) {
  const { opening, parts } = libraryParts(body);
  const hasContents = parts.length > 1;
  return (
    <div className={cn("grid gap-8", hasContents && "shell:grid-cols-[240px_minmax(0,1fr)] shell:gap-12")}>
      {hasContents ? (
        <>
          <nav aria-label="Contents" className="sticky top-20 hidden max-h-[calc(100dvh-7rem)] self-start overflow-y-auto shell:block">
            <div className="type-eyebrow pb-3 text-content-muted">Contents</div>
            <ContentsList parts={parts} />
          </nav>
          <details className="rounded-card border border-surface-border bg-surface-raised px-4 py-3 shell:hidden">
            <summary className="type-eyebrow cursor-pointer text-content-muted">Contents</summary>
            <nav aria-label="Contents" className="pt-3">
              <ContentsList parts={parts} />
            </nav>
          </details>
        </>
      ) : null}
      <article className="max-w-[68ch] min-w-0 break-words">
        {opening ? <Markdown source={withBreaks(opening)} className="[&>*:first-child]:mt-0" /> : null}
        {parts.map((part, index) => {
          const Heading = part.level === 1 ? "h2" : part.level === 2 ? "h3" : "h4";
          return (
            <section key={part.no} aria-labelledby={partId(part.no)}>
              <Heading id={partId(part.no)} className={cn("scroll-mt-20", HEADING_STYLE[part.level], index === 0 && !opening && "mt-0 border-t-0 pt-0")}>
                {part.heading}
              </Heading>
              {part.text ? <Markdown source={withBreaks(part.text)} /> : null}
            </section>
          );
        })}
      </article>
    </div>
  );
}
