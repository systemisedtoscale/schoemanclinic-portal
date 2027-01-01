import { splitCells } from "@/lib/orders/panel-import";

/**
 * Reads a list of research papers pasted from a spreadsheet or saved as CSV. Pure, so the screen and the
 * server use the same rules. References only: any other column, such as an abstract, is ignored.
 */
export const MAX_PAPERS = 5_000;
export const MAX_PAPERS_CHARS = 4_000_000;

export type PaperRow = { title: string; authors: string | null; year: number | null; journal: string | null; topic: string | null; link: string | null };
export type PapersImport = {
  rows: PaperRow[];
  /** Nothing can be imported until this is put right. */
  error?: string;
  /** Rows left out, and why. */
  skipped: string[];
  /** Rows that are imported, without a link that could not be used. */
  notes: string[];
};

const COLUMNS = {
  title: ["title", "paper", "paper title", "article title"],
  authors: ["authors", "author", "author(s)"],
  year: ["year", "publication year", "year published"],
  journal: ["journal", "publication", "source", "journal name"],
  topic: ["topic", "category", "subject", "section"],
  link: ["link", "url", "web address"],
  doi: ["doi"],
} as const;

const LIMITS = { title: 500, authors: 1000, journal: 300, topic: 120 } as const;

function delimiterOf(firstLine: string): string {
  return ["\t", ";", ","].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0]!;
}

/** An https address, or null. A DOI becomes its address at doi.org, which is the same paper over https. */
function linkOf(raw: string, doi: string): string | null {
  const found = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i;
  for (const value of [raw, doi]) {
    const match = found.exec(value);
    if (match) return `https://doi.org/${match[1]}`;
    if (/^https:\/\/[^\s/]+\S*$/.test(value) && URL.canParse(value)) return value;
  }
  return null;
}

export function parsePapers(text: string): PapersImport {
  const fail = (error: string): PapersImport => ({ rows: [], error, skipped: [], notes: [] });
  const clean = text.replace(/^\uFEFF/, "");
  if (!clean.trim()) return fail("Paste the list, or choose a CSV file.");
  if (clean.length > MAX_PAPERS_CHARS) return fail("That list is too long. Split it into smaller files.");
  const table = splitCells(clean, delimiterOf(clean.split(/\r?\n/, 1)[0] ?? ""));
  const headers = (table[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, " "));
  const at = (key: keyof typeof COLUMNS) => headers.findIndex((h) => (COLUMNS[key] as readonly string[]).includes(h));
  const col = { title: at("title"), authors: at("authors"), year: at("year"), journal: at("journal"), topic: at("topic"), link: at("link"), doi: at("doi") };
  if (col.title === -1) return fail("The first row must name the columns: title, authors, year, journal, topic, link. Title is missing.");
  const data = table.slice(1);
  if (data.length > MAX_PAPERS) return fail(`Import up to ${MAX_PAPERS.toLocaleString("en-GB")} papers at a time.`);

  const rows: PaperRow[] = [];
  const skipped: string[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  data.forEach((cells, index) => {
    if (cells.every((c) => !c.trim())) return;
    const line = index + 2;
    const cell = (i: number) => (i === -1 ? "" : (cells[i] ?? "").trim().replace(/\s+/g, " "));
    const title = cell(col.title);
    const rawYear = cell(col.year);
    const year = /^\d{4}(\.0)?$/.test(rawYear) ? Number(rawYear.slice(0, 4)) : null;
    const values = { title, authors: cell(col.authors), journal: cell(col.journal), topic: cell(col.topic) };
    const long = (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).filter((k) => values[k].length > LIMITS[k]);
    if (!title) return void skipped.push(`Row ${line}: no title.`);
    if (long.length) return void skipped.push(`Row ${line}: too long for a reference (${long.join(", ")}).`);
    if (rawYear && (year === null || year < 1500 || year > 2200)) return void skipped.push(`Row ${line}: the year "${rawYear.slice(0, 20)}" is not a year.`);
    const key = `${title.toLowerCase()}|${year ?? 0}`;
    if (seen.has(key)) return void skipped.push(`Row ${line}: the same title and year as an earlier row.`);
    seen.add(key);
    const given = cell(col.link) || cell(col.doi);
    let link = linkOf(cell(col.link), cell(col.doi));
    if (link && link.length > 1000) link = null;
    if (given && !link) notes.push(`Row ${line}: imported without its link, which is not an https address.`);
    rows.push({ title, authors: values.authors || null, year, journal: values.journal || null, topic: values.topic || null, link });
  });
  if (rows.length === 0) return { rows, error: "There are no papers to import under the column names.", skipped, notes };
  return { rows, skipped, notes };
}
