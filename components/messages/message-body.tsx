import Link from "next/link";
import * as React from "react";

import { parseMessage, type Inline } from "@/lib/messages/format";
import { cn } from "@/lib/utils";

function InlineParts({ parts, patientLinks }: { parts: Inline[]; patientLinks: Record<string, string> }) {
  return parts.map((part, index) => {
    switch (part.kind) {
      case "text":
        return <React.Fragment key={index}>{part.text}</React.Fragment>;
      case "code":
        return (
          <code key={index} className="rounded-control bg-surface-sunken px-1 py-0.5 font-mono text-content">
            {part.text}
          </code>
        );
      case "bold":
        return (
          <strong key={index} className="font-semibold">
            <InlineParts parts={part.children} patientLinks={patientLinks} />
          </strong>
        );
      case "italic":
        return (
          <em key={index}>
            <InlineParts parts={part.children} patientLinks={patientLinks} />
          </em>
        );
      case "link":
        return (
          <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">
            {part.href}
          </a>
        );
      case "mention":
        return (
          <span key={index} className="font-medium text-secondary">
            {part.text}
          </span>
        );
      case "ref": {
        const patientId = patientLinks[part.ref];
        return patientId ? (
          <Link key={index} href={`/clinic/patients/${patientId}`} prefetch={false} className="font-medium underline underline-offset-2">
            {part.ref}
          </Link>
        ) : (
          <React.Fragment key={index}>{part.ref}</React.Fragment>
        );
      }
    }
  });
}

function Lines({ lines, patientLinks }: { lines: Inline[][]; patientLinks: Record<string, string> }) {
  return lines.map((line, index) => (
    <React.Fragment key={index}>
      {index > 0 ? "\n" : null}
      <InlineParts parts={line} patientLinks={patientLinks} />
    </React.Fragment>
  ));
}

/**
 * A message's text, with its light formatting (bold, italic, code, code blocks, quotes and lists),
 * mentions of colleagues and @channel highlighted, web addresses as links, and clinic references
 * linked to the patient for those who can open them. Built from React elements only: what a person
 * writes is never read as HTML.
 */
function MessageBody({
  body,
  memberNames,
  patientLinks,
  className,
}: {
  body: string;
  memberNames: string[];
  patientLinks: Record<string, string>;
  className?: string;
}) {
  const blocks = parseMessage(body, memberNames);
  return (
    <div className={cn("type-body flex flex-col gap-1.5 break-words", className)}>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "paragraph":
            return (
              <p key={index} className="whitespace-pre-wrap">
                <Lines lines={block.lines} patientLinks={patientLinks} />
              </p>
            );
          case "code":
            return (
              <pre key={index} className="overflow-x-auto rounded-control border border-surface-border type-small bg-surface-sunken px-3 py-2 font-mono whitespace-pre text-content">
                <code>{block.text}</code>
              </pre>
            );
          case "quote":
            return (
              <blockquote key={index} className="border-l-2 border-secondary-border pl-3 whitespace-pre-wrap text-content-muted">
                <Lines lines={block.lines} patientLinks={patientLinks} />
              </blockquote>
            );
          case "list":
            return (
              <ul key={index} className="list-disc pl-5">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="whitespace-pre-wrap">
                    <InlineParts parts={item} patientLinks={patientLinks} />
                  </li>
                ))}
              </ul>
            );
        }
      })}
    </div>
  );
}

export { MessageBody };
