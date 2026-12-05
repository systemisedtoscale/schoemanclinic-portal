/**
 * The light formatting people can use in team messages, as in Slack: **bold**, _italic_, `code`,
 * ```code blocks```, "> " quotes and "- " lists. Parsed into a small tree that message-body.tsx
 * renders as React elements, so nothing a person writes is ever treated as HTML.
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "bold"; children: Inline[] }
  | { kind: "italic"; children: Inline[] }
  | { kind: "link"; href: string }
  | { kind: "ref"; ref: string }
  | { kind: "mention"; text: string };

export type Block =
  | { kind: "paragraph"; lines: Inline[][] }
  | { kind: "code"; text: string }
  | { kind: "quote"; lines: Inline[][] }
  | { kind: "list"; items: Inline[][] };

const URL = /https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]*_]/.source;
const REF = /\bSC-\d{6}\b/.source;
const CODE = /`([^`\n]+)`/.source;
const BOLD = /\*\*(?=\S)([^\n]*?\S)\*\*/.source;
const ITALIC = /(?<![\p{L}\p{N}_])_(?=\S)([^\n_]*?\S)_(?![\p{L}\p{N}_])/u.source;
const EVERYONE = /(?<![\p{L}\p{N}_@])@channel(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/u.source;

const FENCE = "```";
const QUOTE_LINE = /^>\s?/;
const LIST_LINE = /^\s*[-•]\s+/;

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One pattern for everything inline. At each place the first alternative that fits wins: code before links, links before emphasis. */
function inlinePattern(memberNames: string[]): RegExp {
  const names = [...memberNames].filter(Boolean).sort((a, b) => b.length - a.length).map(escape);
  const mention = names.length ? `@(?:${names.join("|")})|${EVERYONE}` : EVERYONE;
  return new RegExp([CODE, URL, mention, REF, BOLD, ITALIC].map((p) => `(${p})`).join("|"), "gu");
}

function parseInline(text: string, pattern: RegExp, depth = 0): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  // A fresh copy: the pattern is global, and this runs again inside bold and italic.
  for (const match of text.matchAll(new RegExp(pattern.source, pattern.flags))) {
    const [token] = match;
    const at = match.index ?? 0;
    if (at > last) out.push({ kind: "text", text: text.slice(last, at) });
    // The groups are numbered in the order of inlinePattern: code (1, 2), link (3), mention (4), reference (5), bold (6, 7), italic (8, 9).
    if (match[1] !== undefined) out.push({ kind: "code", text: match[2] ?? "" });
    else if (match[3] !== undefined) out.push({ kind: "link", href: token });
    else if (match[4] !== undefined) out.push({ kind: "mention", text: token });
    else if (match[5] !== undefined) out.push({ kind: "ref", ref: token });
    else if (match[6] !== undefined) out.push(depth < 3 ? { kind: "bold", children: parseInline(match[7] ?? "", pattern, depth + 1) } : { kind: "text", text: token });
    else if (match[8] !== undefined) out.push(depth < 3 ? { kind: "italic", children: parseInline(match[9] ?? "", pattern, depth + 1) } : { kind: "text", text: token });
    else out.push({ kind: "text", text: token });
    last = at + token.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/** Splits a message into blocks, each line's inline formatting parsed. */
export function parseMessage(body: string, memberNames: string[] = []): Block[] {
  const pattern = inlinePattern(memberNames);
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (trimmed.startsWith(FENCE)) {
      const rest = trimmed.slice(FENCE.length);
      // A block on one line: ```like this```.
      if (rest.length > FENCE.length - 1 && rest.endsWith(FENCE)) {
        blocks.push({ kind: "code", text: rest.slice(0, -FENCE.length) });
        i += 1;
        continue;
      }
      const code: string[] = rest ? [rest] : [];
      i += 1;
      while (i < lines.length) {
        const next = lines[i] ?? "";
        i += 1;
        if (next.trimEnd().endsWith(FENCE)) {
          const before = next.trimEnd().slice(0, -FENCE.length);
          if (before) code.push(before);
          break;
        }
        code.push(next);
      }
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }

    if (QUOTE_LINE.test(line)) {
      const quoted: Inline[][] = [];
      while (i < lines.length && QUOTE_LINE.test(lines[i] ?? "")) {
        quoted.push(parseInline((lines[i] ?? "").replace(QUOTE_LINE, ""), pattern));
        i += 1;
      }
      blocks.push({ kind: "quote", lines: quoted });
      continue;
    }

    if (LIST_LINE.test(line)) {
      const items: Inline[][] = [];
      while (i < lines.length && LIST_LINE.test(lines[i] ?? "")) {
        items.push(parseInline((lines[i] ?? "").replace(LIST_LINE, ""), pattern));
        i += 1;
      }
      blocks.push({ kind: "list", items });
      continue;
    }

    if (!trimmed) {
      i += 1;
      continue;
    }

    const paragraph: Inline[][] = [];
    while (i < lines.length) {
      const next = lines[i] ?? "";
      if (!next.trim() || next.trim().startsWith(FENCE) || QUOTE_LINE.test(next) || LIST_LINE.test(next)) break;
      paragraph.push(parseInline(next, pattern));
      i += 1;
    }
    blocks.push({ kind: "paragraph", lines: paragraph });
  }
  return blocks;
}

/** The text of a message without its formatting marks, for previews such as search results. */
export function plainText(body: string): string {
  return body
    .replace(/```/g, "")
    .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/(?<![\p{L}\p{N}_])_(?=\S)([^\n_]*?\S)_(?![\p{L}\p{N}_])/gu, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*[-•]\s+/gm, "• ");
}
