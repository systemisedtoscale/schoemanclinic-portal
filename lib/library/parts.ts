/**
 * A long document in parts: each line starting with one, two or three # begins one. The database counts the
 * same lines to say which part a search match is in (public.search_library), so the two rules must stay alike.
 */
const HEADING = /^(#{1,3}) +(\S.*)$/;

export type LibraryPart = { no: number; level: 1 | 2 | 3; heading: string; text: string };

/** The anchor of a part. By number, so two parts with the same heading have different ones. */
export const partId = (no: number) => `part-${no}`;

export function libraryParts(body: string): { opening: string; parts: LibraryPart[] } {
  const opening: string[] = [];
  const parts: (Omit<LibraryPart, "text"> & { lines: string[] })[] = [];
  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    const match = HEADING.exec(line);
    if (match) {
      const heading = match[2]!.replace(/\s#+\s*$/, "").replace(/[*_`]/g, "").trim();
      parts.push({ no: parts.length + 1, level: match[1]!.length as 1 | 2 | 3, heading, lines: [] });
    } else (parts.at(-1)?.lines ?? opening).push(line);
  }
  return { opening: opening.join("\n").trim(), parts: parts.map(({ lines, ...part }) => ({ ...part, text: lines.join("\n").trim() })) };
}

/** Whole chapters, for the assistant: cut at the highest level of heading used more than once. Null when there are none. */
export function libraryChapters(body: string): { no: number; heading: string; text: string }[] | null {
  const { opening, parts } = libraryParts(body);
  const level = ([1, 2, 3] as const).find((l) => parts.filter((p) => p.level === l).length > 1);
  if (!level) return null;
  const chapters: { no: number; heading: string; text: string }[] = opening ? [{ no: 0, heading: "Opening", text: opening }] : [];
  for (const part of parts) {
    const last = chapters.at(-1);
    if (part.level <= level || !last) chapters.push({ no: part.no, heading: part.heading, text: part.text });
    else last.text += `\n\n${"#".repeat(part.level)} ${part.heading}\n${part.text}`;
  }
  return chapters;
}

/** Which parts differ between two versions, by heading, so an approver knows where to look. */
export function comparedParts(before: string, after: string): { added: string[]; changed: string[]; removed: string[] } {
  const byHeading = (body: string) => {
    const { opening, parts } = libraryParts(body);
    const map = new Map<string, string>();
    if (opening) map.set("The opening text", opening);
    for (const part of parts) map.set(part.heading, `${map.has(part.heading) ? `${map.get(part.heading)}\n\n` : ""}${part.text}`);
    return map;
  };
  const old = byHeading(before);
  const now = byHeading(after);
  return {
    added: [...now.keys()].filter((h) => !old.has(h)),
    changed: [...now.keys()].filter((h) => old.has(h) && old.get(h) !== now.get(h)),
    removed: [...old.keys()].filter((h) => !now.has(h)),
  };
}
