import { NextResponse, type NextRequest } from "next/server";

import { getUnreadMessageCount } from "@/lib/data/messages";
import { json, staffFromOwnPage } from "@/lib/http/clinic-route";
import { createClient } from "@/lib/supabase/server";

/**
 * What a push notification should say, asked by the device's service worker once a push arrives
 * (pushes carry no content). The person's newest unread notice, or their unread team messages.
 * Titles only, as the notices are written: never clinical detail.
 */
export async function GET(request: NextRequest) {
  const user = await staffFromOwnPage(request);
  if (user instanceof NextResponse) return user;
  const supabase = await createClient();
  const [notice, unread] = await Promise.all([
    supabase.from("notifications").select("title, body, link, created_at").eq("user_id", user.id).is("read_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    getUnreadMessageCount().catch(() => 0),
  ]);
  const recentNotice = notice.data && Date.now() - Date.parse(notice.data.created_at) < 15 * 60_000 ? notice.data : null;
  if (recentNotice) return json({ title: recentNotice.title, body: recentNotice.body ?? "", link: recentNotice.link && /^\/(?![/\\])/.test(recentNotice.link) ? recentNotice.link : "/clinic" });
  if (unread > 0) return json({ title: unread === 1 ? "A new team message" : `${unread} unread team messages`, body: unread === 1 ? "Open Clinic Hub to read it." : "Open Clinic Hub to read them.", link: "/clinic/messages" });
  return json({ title: "Clinic Hub", body: "There is something new for you.", link: "/clinic" });
}
