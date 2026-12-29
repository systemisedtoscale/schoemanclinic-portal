import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";

export type ShellNotification = {
  id: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
  /** A page inside Clinic Hub the alert opens; null when it has none or the stored value is not a safe path. */
  link: string | null;
};

/** Only a path inside this site is followed: never another address, never a protocol-relative one. */
export function safeInternalLink(value: string | null): string | null {
  return value && /^\/(?![/\\])[\w\-./?=&%#:]*$/.test(value) ? value : null;
}

export const getNotifications = cache(async (userId: string): Promise<ShellNotification[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, title, body, read_at, created_at, link")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) throw new Error("Could not load notifications.");
  return data.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    readAt: row.read_at,
    createdAt: row.created_at,
    link: safeInternalLink(row.link),
  }));
});

export type ShellLocation = { id: string; name: string };

export const getLocations = cache(async (): Promise<ShellLocation[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("locations").select("id, name").order("name");
  if (error) throw new Error("Could not load locations.");
  return data;
});
