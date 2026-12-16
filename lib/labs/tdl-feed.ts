import "server-only";

import { createHash } from "node:crypto";

import type { Json } from "@/lib/database.types";
import { Hl7Error, holdReason, parseHl7Result } from "@/lib/labs/hl7";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * TDL's results by HL7 file (Mark Barretto, TDL, 9 December 2026). TDL writes one HL7 results file
 * per order into an Azure Blob Storage container; Clinic Hub reads each, files it through
 * receive_lab_feed (matched by our order number, surname and date of birth) and deletes it, as TDL
 * asks. A file that cannot be read is left for a person and logged by name only.
 *
 * TDL_AZURE_RESULTS_URL is the container's address with a shared access signature that allows list,
 * read and delete (https://<account>.blob.core.windows.net/<container>?sv=...&sig=...). It is a
 * secret: Vercel, marked Sensitive. TDL_AZURE_RESULTS_PREFIX, optional, is the folder TDL writes to.
 */

const TIMEOUT_MS = 15_000;
const MAX_FILE_BYTES = 2_000_000;
const PAGE = 100;
const MAX_PAGES = 5;

export type FeedRun = { read: number; imported: number; waiting: number; duplicates: number; unreadable: number };

export function isTdlFeedConfigured(): boolean {
  return containerUrl() !== null;
}

/** The container address, only if it is an https Azure Blob address with a signature. */
function containerUrl(): URL | null {
  const raw = process.env.TDL_AZURE_RESULTS_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".blob.core.windows.net") || !url.searchParams.get("sig")) return null;
    if (url.pathname.split("/").filter(Boolean).length !== 1) return null;
    return url;
  } catch {
    return null;
  }
}

function blobUrl(container: URL, name: string): string {
  const url = new URL(container);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/${name.split("/").map(encodeURIComponent).join("/")}`;
  return url.toString();
}

async function azure(url: string, method: "GET" | "DELETE"): Promise<Response> {
  return fetch(url, {
    method,
    headers: { "x-ms-version": "2021-12-02" },
    cache: "no-store",
    // The address carries the signature: never follow it elsewhere.
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

const xmlText = (v: string) => v.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/**
 * The names of the files waiting, page by page (up to 500), so a file that cannot be read never
 * hides the ones after it.
 */
async function listFiles(container: URL): Promise<string[]> {
  const names: string[] = [];
  let marker = "";
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(container);
    url.searchParams.set("restype", "container");
    url.searchParams.set("comp", "list");
    url.searchParams.set("maxresults", String(PAGE));
    const prefix = process.env.TDL_AZURE_RESULTS_PREFIX;
    if (prefix) url.searchParams.set("prefix", prefix);
    if (marker) url.searchParams.set("marker", marker);
    const response = await azure(url.toString(), "GET");
    if (!response.ok) throw new Error(`TDL results container answered ${response.status}.`);
    const xml = await response.text();
    for (const m of xml.matchAll(/<Blob>[\s\S]*?<Name>([^<]+)<\/Name>/g)) {
      const name = xmlText(m[1]!);
      if (/\.(hl7|txt)$/i.test(name)) names.push(name);
    }
    marker = xmlText(/<NextMarker>([^<]*)<\/NextMarker>/.exec(xml)?.[1] ?? "");
    if (!marker) break;
  }
  return names;
}

const nameHash = (name: string) => createHash("sha256").update(name).digest("hex");

/**
 * New files first, in the order listed; then files that failed before, the longest untried first.
 * So a file that can never be filed cannot use up a run's time ahead of a new result. If the record
 * of failures cannot be read, the listed order is kept.
 */
async function freshFirst(admin: ReturnType<typeof pendingAdmin>, names: string[]): Promise<string[]> {
  if (names.length === 0) return names;
  const { data, error } = await admin.rpc("lab_feed_failures_among", { _hashes: names.map(nameHash) });
  if (error || !data) {
    console.error("The record of failed TDL results files could not be read.");
    return names;
  }
  const failed = new Map(data.map((f) => [f.name_hash, f.last_failed_at]));
  const fresh = names.filter((n) => !failed.has(nameHash(n)));
  const again = names.filter((n) => failed.has(nameHash(n))).sort((a, b) => failed.get(nameHash(a))!.localeCompare(failed.get(nameHash(b))!));
  return [...fresh, ...again];
}

/**
 * Reads every waiting TDL results file, within a time budget. Never throws: a failure is logged and
 * counted, and the file stays in the container for the next run.
 */
export async function collectTdlResults(budgetMs = 20_000): Promise<FeedRun> {
  const run: FeedRun = { read: 0, imported: 0, waiting: 0, duplicates: 0, unreadable: 0 };
  const container = containerUrl();
  if (!container) return run;
  const deadline = Date.now() + budgetMs;
  let names: string[];
  try {
    names = await listFiles(container);
  } catch {
    console.error("TDL results container could not be listed.");
    return run;
  }
  const admin = pendingAdmin(createAdminClient());
  // Failed files PAs are due to hear about: new ones, and stuck ones once a day.
  const toAnnounce: string[] = [];
  for (const name of await freshFirst(admin, names)) {
    if (Date.now() > deadline) break;
    try {
      const response = await azure(blobUrl(container, name), "GET");
      if (!response.ok) throw new Error(`read ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > MAX_FILE_BYTES) throw new Hl7Error("too large");
      // TDL sends Latin-1 (their QR and HL7 specs).
      const message = parseHl7Result(new TextDecoder("latin1").decode(bytes));
      run.read += 1;
      const { data, error } = await admin.rpc("receive_lab_feed", {
        _provider: "tdl",
        _message_id: message.messageId,
        _order_number: message.orderNumber,
        _lab_number: message.labNumber ?? "",
        _surname: message.patient.surname,
        _forename: message.patient.forename,
        _dob: message.patient.dateOfBirth as string,
        _sample_date: message.sampleDate as string,
        _tests: message.tests as unknown as Json,
        _hold: holdReason(message) ?? "",
      });
      const row = data?.[0];
      if (error || !row) throw new Error("not filed");
      if (!row.is_new) run.duplicates += 1;
      else if (row.status === "imported") run.imported += 1;
      else run.waiting += 1;
      const cleared = await admin.rpc("clear_lab_feed_failure", { _hash: nameHash(name) });
      if (cleared.error) console.error("A filed TDL results file could not be cleared from the failure record.");
      // Filed (or already filed): TDL asks for processed files to be deleted. A failed delete is not
      // a failed file: the next run finds it already filed and tries again.
      const removed = await azure(blobUrl(container, name), "DELETE").catch(() => null);
      if (!removed || (!removed.ok && removed.status !== 404)) console.error("A filed TDL results file could not be deleted from the container.");
    } catch (e) {
      run.unreadable += 1;
      const noted = await admin.rpc("note_lab_feed_failure", { _hash: nameHash(name) });
      // If it cannot be noted, say so rather than stay quiet.
      if (noted.error || noted.data) toAnnounce.push(nameHash(name));
      // The file name only: never its contents, which name the patient.
      console.error(`TDL results file ${name.slice(0, 120)} not filed (${e instanceof Hl7Error ? "unreadable" : "error"}).`);
    }
  }
  if (run.imported + run.waiting + toAnnounce.length > 0) {
    const told = await announceFeed({ ...run, unreadable: toAnnounce.length });
    // Marked only once the alert is saved, so a lost alert is tried again on the next run.
    if (told && toAnnounce.length > 0) await admin.rpc("mark_lab_feed_failures_announced", { _hashes: toAnnounce });
  }
  return run;
}

/** Tells PAs and doctors in Clinic Hub: counts and a link only, never a name or a test. True once saved. */
async function announceFeed(run: FeedRun): Promise<boolean> {
  try {
    const admin = createAdminClient();
    const roles = await admin.from("user_roles").select("user_id, role, profile:profiles!user_roles_user_id_fkey!inner(status)").in("role", ["pa", "doctor"]);
    if (roles.error) throw new Error("no recipients");
    const recipients = new Set<string>();
    // PAs hear about everything; doctors only when there is something for them to review.
    for (const row of roles.data ?? []) if (row.profile?.status !== "suspended" && (row.role === "pa" || run.imported > 0)) recipients.add(row.user_id);
    if (recipients.size === 0) return false;
    const parts = [
      run.imported ? `${run.imported} filed for a doctor's review` : null,
      run.waiting ? `${run.waiting} waiting for a PA` : null,
      run.unreadable ? `${run.unreadable} could not be filed and stay with TDL (ask TDL to check them)` : null,
    ].filter(Boolean);
    const saved = await admin.from("notifications").insert(
      [...recipients].map((userId) => ({
        user_id: userId,
        topic: "results" as const,
        title: "Results have arrived from TDL",
        body: `${parts.join(", ")}.`,
        link: "/clinic/results",
      })),
    );
    if (saved.error) throw new Error("not saved");
    return true;
  } catch {
    console.error("TDL results alert not sent.");
    return false;
  }
}
