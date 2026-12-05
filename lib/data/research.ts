import "server-only";

import { z } from "zod";

import { pendingClient } from "@/lib/supabase/pending";

export type TrackedPair = {
  medicine: string;
  marker: string;
  unit: string | null;
  latestOn: string;
  firstOn: string;
  /** Patients with a result before starting, now and when first recorded. */
  patientsNow: number;
  patientsFirst: number;
  change3: number | null;
  change6: number | null;
};

/**
 * The research figures Clinic Hub records each night, one line per medicine and marker: where they
 * stand now and since when they have been followed. Doctors and admins only (row-level security).
 */
export async function getTrackedResearch(): Promise<TrackedPair[]> {
  const supabase = await pendingClient();
  const latest = await supabase.from("research_snapshots").select("taken_on").order("taken_on", { ascending: false }).limit(1).maybeSingle();
  if (!latest.data) return [];
  // Only pairs still at five or more patients on the latest night are shown.
  const [today, firsts] = await Promise.all([
    supabase.from("research_snapshots").select("medicine, marker_id, timepoint, patients, average_change, unit").eq("taken_on", latest.data.taken_on).limit(1000),
    supabase.rpc("research_first_seen", {} as Record<PropertyKey, never>),
  ]);
  if (today.error || !today.data?.length) return [];
  const markerIds = [...new Set(today.data.map((r) => r.marker_id))];
  const markers = await supabase.from("markers").select("id, name").in("id", markerIds);
  const markerName = new Map((markers.data ?? []).map((m) => [m.id, m.name]));
  const first = new Map<string, { on: string; patients: number }>();
  for (const r of firsts.data ?? []) {
    const key = `${r.medicine}|${r.marker_id}`;
    first.set(key, { on: r.first_on, patients: r.patients });
  }

  const pairs = new Map<string, TrackedPair>();
  for (const r of today.data) {
    const key = `${r.medicine}|${r.marker_id}`;
    const since = first.get(key);
    const pair = pairs.get(key) ?? {
      medicine: r.medicine,
      marker: markerName.get(r.marker_id) ?? "Marker",
      unit: r.unit,
      latestOn: latest.data.taken_on,
      firstOn: since?.on ?? latest.data.taken_on,
      patientsNow: 0,
      patientsFirst: since?.patients ?? 0,
      change3: null,
      change6: null,
    };
    if (r.timepoint === "Before") pair.patientsNow = r.patients;
    if (r.timepoint === "About 3 months") pair.change3 = r.average_change;
    if (r.timepoint === "About 6 months") pair.change6 = r.average_change;
    pairs.set(key, pair);
  }
  return [...pairs.values()].filter((p) => p.patientsNow > 0).sort((a, b) => b.patientsNow - a.patientsNow || a.medicine.localeCompare(b.medicine));
}

const digestItems = z.array(z.object({ theme: z.string(), detail: z.string(), how_often: z.string() }));

export type NoteDigest = { weekStart: string; notesRead: number; items: z.infer<typeof digestItems> };

/** The weekly digests of the team's notes, newest first. Doctors only (row-level security). */
export async function getNoteDigests(limit = 6): Promise<NoteDigest[]> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("note_digests").select("week_start, notes_read, items").order("week_start", { ascending: false }).limit(limit);
  if (error) return [];
  return (data ?? []).flatMap((d) => {
    const items = digestItems.safeParse(d.items);
    return items.success ? [{ weekStart: d.week_start, notesRead: d.notes_read, items: items.data }] : [];
  });
}
