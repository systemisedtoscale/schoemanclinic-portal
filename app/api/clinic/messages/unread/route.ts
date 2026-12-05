import { type NextRequest } from "next/server";

import { getUnreadMessageCount } from "@/lib/data/messages";
import { json, staffFromOwnPage } from "@/lib/http/clinic-route";

/**
 * The Team messages unread count for the sidebar, without muted conversations. Asked every half
 * minute by the clinic's own pages while the tab is in view; read through the person's session.
 */
export async function GET(request: NextRequest) {
  const user = await staffFromOwnPage(request);
  if (!("id" in user)) return user;
  return json({ count: await getUnreadMessageCount() });
}
