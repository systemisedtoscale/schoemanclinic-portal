import "server-only";

import { highLevels } from "@/lib/environment/levels";
import { pushTo } from "@/lib/push/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * After the morning's environment figures: a portal notice to each consenting patient whose postcode
 * area has high air pollution or pollen today, once a day. It names the area and what is high, and
 * suggests nothing medical.
 */
export async function sendEnvironmentAlerts(): Promise<number> {
  const admin = pendingAdmin(createAdminClient());
  const today = new Date().toISOString().slice(0, 10);
  const { data: rows } = await admin
    .from("environment_readings")
    .select("area_id, pm2_5, pm10, ozone, grass_pollen, birch_pollen")
    .eq("day", today);
  const { data: areas } = await admin.from("environment_areas").select("id, outcode");
  const outcodes = new Map((areas ?? []).map((a) => [a.id, a.outcode]));
  let sent = 0;
  for (const row of rows ?? []) {
    const outcode = outcodes.get(row.area_id);
    if (!outcode) continue;
    const level = highLevels(row);
    if (level.words.length === 0) continue;
    const { data: people } = await admin.rpc("environment_alert_recipients", { _outcode: outcode });
    const title = level.air && level.pollen ? "Air quality and pollen today" : level.air ? "Air quality today" : "Pollen today";
    const body = `High ${level.words.join(", ")} around ${outcode} today. If this affects you, you may want to plan your day with it in mind.`;
    const link = "/portal";
    const recipients: string[] = [];
    for (const person of people ?? []) {
      // Once a day for each person.
      const already = await admin.from("notifications").select("id").eq("user_id", person.user_id).eq("title", title).gte("created_at", `${today}T00:00:00Z`).limit(1);
      if (already.data?.length) continue;
      const inserted = await admin.from("notifications").insert({ user_id: person.user_id, topic: "messages", title, body, link });
      if (!inserted.error) {
        recipients.push(person.user_id);
        sent += 1;
      }
    }
    if (recipients.length) await pushTo(recipients);
  }
  return sent;
}
