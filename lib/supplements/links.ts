/** Supplements as the list and a letter show them, shared by the screens and the server. */

/** A supplement as a letter keeps it: copied from the clinic's list by the database when the draft is saved. */
export type SupplementLink = { id: string; name: string; brand: string | null; supplier: string; link: string; code: string | null };

// The same rule as the check on public.supplements: https, a plain host, no sign-in details and no spaces.
const HTTPS = /^https:\/\/[A-Za-z0-9.-]+([/?#][^\s"<>]*)?$/;

/** The address in its standard form if it is an https link the clinic may use, otherwise null. */
export function httpsLink(value: string): string | null {
  if (value.length > 500 || !HTTPS.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

/** What a letter has stored may be any JSON: only complete entries with an https link are read. */
export function readSupplementLinks(value: unknown): SupplementLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const e = entry as Record<string, unknown>;
    const link = typeof e.link === "string" ? httpsLink(e.link) : null;
    if (!link || typeof e.id !== "string" || typeof e.name !== "string" || typeof e.supplier !== "string") return [];
    return [{ id: e.id, name: e.name, brand: typeof e.brand === "string" ? e.brand : null, supplier: e.supplier, link, code: typeof e.code === "string" ? e.code : null }];
  });
}

/** Do two letters' worth of links read the same: the same products, in order, with the same details? */
export function sameSupplementLinks(a: unknown, b: unknown): boolean {
  const flat = (value: unknown) => JSON.stringify(readSupplementLinks(value).map((s) => [s.id, s.name, s.brand, s.supplier, s.link, s.code]));
  return flat(a) === flat(b);
}

/** The words the link is on: the product and, when there is one, its brand. */
export function supplementTitle({ name, brand }: { name: string; brand: string | null }): string {
  return brand ? `${name}, ${brand}` : name;
}

/** The line under it in the letter: where to buy it and the clinic's code. */
export function supplementDetail({ supplier, code }: { supplier: string; code: string | null }): string {
  return code ? `From ${supplier}, with discount code ${code}` : `From ${supplier}`;
}
