import "server-only";

import { getNhsWebsiteApiKey } from "@/lib/env";

/**
 * What a doctor sees beside a medicine as they type it: the NHS website's own words on taking it
 * with other medicines, pregnancy, breastfeeding and side effects, and links to the medicine on the
 * NHS website and in the BNF. No AI decides anything here, and nothing about the patient is sent:
 * only the medicine's name goes to the NHS. The BNF itself needs a licence for software to read it,
 * so the doctor opens it with one click instead.
 */

export type MedicineSection = { heading: string; text: string };
export type MedicineInfo = {
  name: string;
  nhsUrl: string;
  bnfUrl: string;
  /** The NHS website was asked (the key is set and it answered). */
  checked: boolean;
  /** The NHS website's page was found and read. */
  found: boolean;
  sections: MedicineSection[];
};

const API = "https://api.service.nhs.uk/nhs-website-content/medicines/";
const WANTED = /other medicines|interact|pregnan|breastfeed|side effect|who can and cannot|cannot take|can and cannot/i;
const MAX_TEXT = 1200;

/** The NHS website's address for a medicine: lower case, words joined with hyphens. */
export function medicineSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b\d+(\.\d+)?\s*(mg|mcg|micrograms?|g|ml|%|iu|units?)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function plain(html: string): string {
  return html
    .replace(/<\/(p|li|h\d)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "’")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Walks the page's parts and keeps each headed section with its text, wherever it sits. */
function collect(node: unknown, out: MedicineSection[], heading: string | null = null): void {
  if (Array.isArray(node)) {
    node.forEach((n) => collect(n, out, heading));
    return;
  }
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  const own = typeof obj.headline === "string" ? obj.headline : typeof obj.name === "string" && obj["@type"] === "WebPageElement" ? obj.name : null;
  const here = own ?? heading;
  if (here && typeof obj.text === "string" && obj.text.trim()) {
    const text = plain(obj.text);
    const existing = out.find((s) => s.heading === here);
    if (existing) existing.text = `${existing.text}\n${text}`.trim();
    else out.push({ heading: here, text });
  }
  for (const key of ["mainEntityOfPage", "hasPart", "mainEntity"]) if (key in obj) collect(obj[key], out, here);
}

export async function getMedicineInfo(rawName: string): Promise<MedicineInfo> {
  const name = rawName.trim().slice(0, 120);
  const slug = medicineSlug(name);
  const query = encodeURIComponent(name);
  const base: MedicineInfo = {
    name,
    nhsUrl: slug ? `https://www.nhs.uk/medicines/${slug}/` : `https://www.nhs.uk/search/results?q=${query}`,
    bnfUrl: `https://bnf.nice.org.uk/search/?q=${query}`,
    checked: false,
    found: false,
    sections: [],
  };
  const key = getNhsWebsiteApiKey();
  if (!key || !slug) return { ...base, nhsUrl: `https://www.nhs.uk/search/results?q=${query}` };

  try {
    const response = await fetch(`${API}${slug}/?modules=true`, {
      headers: { apikey: key, accept: "application/json" },
      signal: AbortSignal.timeout(6000),
      // The key goes only to the NHS: a redirect elsewhere is refused, not followed.
      redirect: "error",
      // The NHS pages change rarely: keep each for a day.
      next: { revalidate: 86_400 },
    });
    if (response.status === 404) return { ...base, checked: true, nhsUrl: `https://www.nhs.uk/search/results?q=${query}` };
    if (!response.ok) return { ...base, nhsUrl: `https://www.nhs.uk/search/results?q=${query}` };
    const page = (await response.json()) as Record<string, unknown>;
    const sections: MedicineSection[] = [];
    collect(page, sections);
    const kept = sections
      .filter((s) => WANTED.test(s.heading))
      .map((s) => ({ heading: s.heading, text: s.text.length > MAX_TEXT ? `${s.text.slice(0, MAX_TEXT).trimEnd()}…` : s.text }))
      .slice(0, 6);
    const url = typeof page.url === "string" && page.url.startsWith("https://www.nhs.uk/") ? page.url : base.nhsUrl;
    return { ...base, nhsUrl: url, checked: true, found: true, sections: kept };
  } catch {
    return base;
  }
}
