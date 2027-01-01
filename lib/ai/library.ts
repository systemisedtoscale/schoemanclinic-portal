import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { libraryChapters, partId } from "@/lib/library/parts";
import type { LibraryKind } from "@/lib/library/sections";
import type { PendingDatabase } from "@/lib/supabase/pending";
import { pendingClient } from "@/lib/supabase/pending";

/** A document for the assistant, or one chapter of a long one. */
export type LibraryText = { id: string; title: string; kind: string; body: string; source: string | null; part: number };

/** Where a cited document opens: at the chapter, when it was read by chapter. */
export const libraryHref = (d: LibraryText) => `/clinic/library/${d.id}${d.part ? `#${partId(d.part)}` : ""}`;

/** Longer than this, a document with chapters is read chapter by chapter, so a source names the chapter. */
const LONG = 20_000;

/** What a document takes up in the prompt, with its title, source and tag. */
const size = (d: LibraryText) => d.body.length + d.title.length + (d.source?.length ?? 0) + 100;

/** Library text cannot close its own document or open another. */
export const inert = (text: string) => text.replace(/</g, "&lt;");

/** How many of the question's words the text holds; a word in the title counts three times. */
function relevance(d: LibraryText, words: string[]): number {
  const title = d.title.toLowerCase();
  const body = d.body.toLowerCase();
  return words.reduce((sum, w) => sum + (title.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0), 0);
}

/**
 * Library text for the assistant, newest first: approved and marked for it. library_documents holds approved
 * text only, and versions waiting for approval are in another table, which nothing here reads. When it does not
 * all fit, the parts closest to the question come first (with no question, short documents before a
 * handbook's chapters, so it cannot crowd them out) and `leftOut` says how many were not read.
 */
export async function readLibrary({
  kinds,
  budgetChars = 400_000,
  client,
  question = "",
}: {
  kinds?: LibraryKind[];
  budgetChars?: number;
  /** The nightly job passes its own client; screens use the person's session. */
  client?: SupabaseClient<PendingDatabase>;
  question?: string;
}): Promise<{ docs: LibraryText[]; leftOut: number }> {
  const supabase = client ?? (await pendingClient());
  let query = supabase
    .from("library_documents")
    .select("id, title, kind, body, source")
    .eq("use_for_ai", true)
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (kinds?.length) query = query.in("kind", kinds);
  const { data } = await query;
  const all = (data ?? []).flatMap((d): LibraryText[] => {
    const chapters = d.body.length > LONG ? libraryChapters(d.body) : null;
    return chapters ? chapters.map((c) => ({ ...d, title: `${d.title}: ${c.heading.slice(0, 200)}`, body: c.text || c.heading.slice(0, 200), part: c.no })) : [{ ...d, part: 0 }];
  });
  const words = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])];
  const tooLong = all.reduce((sum, d) => sum + size(d), 0) > budgetChars;
  const order = all.map((d, index) => ({ index, score: !tooLong ? 0 : words.length ? relevance(d, words) : d.part ? 0 : 1 })).sort((a, b) => b.score - a.score || a.index - b.index);
  const chosen = new Set<number>();
  let used = 0;
  for (const { index, score } of order) {
    // Over the limit, a chapter with none of the question's words only adds cost.
    if (tooLong && words.length && score === 0) break;
    const length = size(all[index]!);
    if (used + length > budgetChars) continue;
    used += length;
    chosen.add(index);
  }
  return { docs: all.filter((_, index) => chosen.has(index)), leftOut: all.length - chosen.size };
}

export async function libraryForAi(kinds?: LibraryKind[], budgetChars?: number, client?: SupabaseClient<PendingDatabase>): Promise<LibraryText[]> {
  return (await readLibrary({ kinds, budgetChars, client })).docs;
}

/** The library as one block of text for the model, each document tagged so answers can cite it. */
export function libraryBlock(docs: { id: string; title: string; kind: string; body: string; source: string | null }[], prefix = "K"): { text: string; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const text = docs
    .map((d, i) => {
      const tag = `${prefix}${i + 1}`;
      ids.set(tag, d.id);
      return `<document id="${tag}" kind="${d.kind}" title="${inert(d.title).replace(/"/g, "'")}"${d.source ? ` source="${inert(d.source).replace(/"/g, "'")}"` : ""}>\n${inert(d.body)}\n</document>`;
    })
    .join("\n\n");
  return { text, ids };
}
