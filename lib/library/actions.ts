"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { libraryAccess } from "@/lib/library/access";
import { parsePapers, type PaperRow } from "@/lib/library/papers-import";
import { KIND_KEYS, MAX_LIBRARY_CHARS } from "@/lib/library/sections";
import { pendingClient } from "@/lib/supabase/pending";

export type LibraryFormState = { error?: string; saved?: string };

const fields = z.object({
  title: z.string().trim().min(1, "Give it a title.").max(200, "Use 200 characters or fewer for the title."),
  kind: z.enum(KIND_KEYS, "Choose what kind of document it is."),
  body: z.string().trim().min(1, "Paste or write the text.").max(MAX_LIBRARY_CHARS, "That is too long: split it into two documents."),
  tags: z.string().max(400, "Use 400 characters or fewer for the tags."),
  source: z.string().trim().max(500, "Use 500 characters or fewer for the source."),
  useForAi: z.boolean(),
  deidentified: z.literal(true, "Confirm that no patient can be identified from it."),
});

const NOT_SAVED = "We could not save that. Please try again.";
const NOT_FOUND = "That could not be found.";
const MOVED_ON = "This is no longer waiting, or its author has changed it since you opened it. Reload the page and read it again.";

/** Row-level security and the approval functions decide; this only turns away people who would be refused. */
async function requireKeeper(need: "adds" | "approves") {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.isStaff) redirect("/clinic");
  const access = libraryAccess(user.roles);
  if (!access[need]) redirect("/clinic/library");
  return access;
}

const tagList = (raw: string) => [...new Set(raw.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20).map((t) => t.slice(0, 40));

function refresh() {
  // The layout too: the sidebar counts what waits for approval.
  revalidatePath("/clinic", "layout");
}

/**
 * Saves a version as a draft, or sends it for approval. Nothing here reaches the library: an approved
 * document keeps showing until an approver approves the new version. An approver may do both at once.
 */
export async function saveLibraryVersion(_state: LibraryFormState, formData: FormData): Promise<LibraryFormState> {
  const access = await requireKeeper("adds");
  const parsed = fields.safeParse({
    title: formData.get("title"),
    kind: formData.get("kind"),
    body: String(formData.get("body") ?? "").replace(/\r\n?/g, "\n"),
    tags: formData.get("tags") ?? "",
    source: formData.get("source") ?? "",
    useForAi: formData.get("useForAi") === "on",
    deidentified: formData.get("deidentified") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;
  const intent = formData.get("intent");
  const approveNow = intent === "approve" && access.approves;
  const row = { title: d.title, kind: d.kind, body: d.body, tags: tagList(d.tags), source: d.source || null, use_for_ai: d.useForAi, status: intent === "draft" ? "draft" : "waiting" };
  const supabase = await pendingClient();

  const versionId = formData.get("id");
  let saved: { id: string; submitted_at: string | null; based_on: number | null } | null;
  if (versionId) {
    const id = z.uuid().safeParse(versionId);
    if (!id.success) return { error: NOT_FOUND };
    const { data, error } = await supabase.from("library_versions").update(row).eq("id", id.data).in("status", ["draft", "declined"]).select("id, submitted_at, based_on").maybeSingle();
    if (error || !data) return { error: NOT_SAVED };
    saved = data;
  } else {
    const document = z.object({ id: z.uuid(), basedOn: z.coerce.number().int().positive() }).safeParse({ id: formData.get("documentId"), basedOn: formData.get("basedOn") });
    if (formData.get("documentId") && !document.success) return { error: NOT_FOUND };
    const { data, error } = await supabase
      .from("library_versions")
      .insert({ ...row, document_id: document.success ? document.data.id : null, based_on: document.success ? document.data.basedOn : null })
      .select("id, submitted_at, based_on")
      .single();
    if (error) return { error: NOT_SAVED };
    saved = data;
  }

  let next = `/clinic/library/versions/${saved.id}`;
  if (approveNow && saved.submitted_at) {
    // If this fails it is still saved and waiting, and its own page offers approval again.
    const { data, error } = await supabase.rpc("approve_library_version", { _version: saved.id, _submitted_at: saved.submitted_at, _live: saved.based_on });
    if (!error && data) next = `/clinic/library/${data}`;
  }
  refresh();
  if (versionId && intent === "draft") return { saved: "Draft saved." };
  redirect(next);
}

/** The author takes their own waiting version back to a draft, to change it. */
export async function takeBackLibraryVersion(_state: LibraryFormState, formData: FormData): Promise<LibraryFormState> {
  await requireKeeper("adds");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: NOT_FOUND };
  const { data, error } = await (await pendingClient()).from("library_versions").update({ status: "draft" }).eq("id", id.data).eq("status", "waiting").select("id");
  if (error || !data?.length) return { error: "It could not be taken back. It may have been approved or declined: reload the page." };
  refresh();
  return {};
}

/** The author removes their own version that was never approved. It is archived, not deleted. */
export async function removeLibraryVersion(_state: LibraryFormState, formData: FormData): Promise<LibraryFormState> {
  await requireKeeper("adds");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: NOT_FOUND };
  const { data, error } = await (await pendingClient())
    .from("library_versions")
    .update({ status: "draft", archived_at: new Date().toISOString() })
    .eq("id", id.data)
    .select("id");
  if (error || !data?.length) return { error: "We could not remove it. Please try again." };
  refresh();
  redirect("/clinic/library");
}

const decision = z.object({ id: z.uuid(), submittedAt: z.iso.datetime({ offset: true }) });

export async function approveLibraryVersion(_state: LibraryFormState, formData: FormData): Promise<LibraryFormState> {
  await requireKeeper("approves");
  const d = decision.extend({ live: z.coerce.number().int().nonnegative() }).safeParse({ id: formData.get("id"), submittedAt: formData.get("submittedAt"), live: formData.get("live") });
  if (!d.success) return { error: NOT_FOUND };
  const { data, error } = await (await pendingClient()).rpc("approve_library_version", { _version: d.data.id, _submitted_at: d.data.submittedAt, _live: d.data.live || null });
  if (error || !data) return { error: error?.code === "22023" ? MOVED_ON : "We could not approve it. Please try again." };
  refresh();
  redirect(`/clinic/library/${data}`);
}

export async function declineLibraryVersion(_state: LibraryFormState, formData: FormData): Promise<LibraryFormState> {
  await requireKeeper("approves");
  const d = decision.safeParse({ id: formData.get("id"), submittedAt: formData.get("submittedAt") });
  const reason = z.string().trim().min(1, "Give a short reason: its author reads it.").max(500, "Use 500 characters or fewer.").safeParse(formData.get("reason"));
  if (!d.success) return { error: NOT_FOUND };
  if (!reason.success) return { error: reason.error.issues[0]?.message };
  const { error } = await (await pendingClient()).rpc("decline_library_version", { _version: d.data.id, _submitted_at: d.data.submittedAt, _reason: reason.data });
  if (error) return { error: error.code === "22023" ? MOVED_ON : "We could not save that. Please try again." };
  refresh();
  return { saved: "Declined. Its author can read your reason." };
}

export async function archiveLibraryDocument(_state: LibraryFormState, formData: FormData): Promise<LibraryFormState> {
  await requireKeeper("approves");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: NOT_FOUND };
  const { data, error } = await (await pendingClient()).from("library_documents").update({ archived_at: new Date().toISOString() }).eq("id", id.data).select("id");
  if (error || !data?.length) return { error: "We could not archive it. Please try again." };
  refresh();
  redirect("/clinic/library");
}

export type PapersImportState = {
  error?: string;
  saved?: string;
  preview?: { total: number; sample: PaperRow[]; skipped: string[]; notes: string[] };
};

/** Approvers load the list of papers. "preview" reads it and shows what would happen; "import" reads it again and saves it, all or none. */
export async function importPapers(_state: PapersImportState, formData: FormData): Promise<PapersImportState> {
  await requireKeeper("approves");
  const parsed = parsePapers(typeof formData.get("data") === "string" ? (formData.get("data") as string) : "");
  const preview = { total: parsed.rows.length, sample: parsed.rows.slice(0, 10), skipped: parsed.skipped, notes: parsed.notes };
  if (parsed.error) return { error: parsed.error, preview };
  if (formData.get("mode") !== "import") return { preview };
  const { data, error } = await (await pendingClient()).rpc("import_library_papers", { _papers: parsed.rows });
  const result = data?.[0];
  if (error || !result) return { error: "We could not import the list. Nothing was saved. Please try again.", preview };
  refresh();
  const unchanged = parsed.rows.length - result.added - result.updated;
  return { saved: `${result.added} added, ${result.updated} brought up to date, ${unchanged} already listed.` };
}

export async function archivePaper(_state: LibraryFormState, formData: FormData): Promise<LibraryFormState> {
  await requireKeeper("approves");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: NOT_FOUND };
  const { data, error } = await (await pendingClient()).from("library_papers").update({ archived_at: new Date().toISOString() }).eq("id", id.data).select("id");
  if (error || !data?.length) return { error: "We could not remove it. Please try again." };
  refresh();
  return {};
}
