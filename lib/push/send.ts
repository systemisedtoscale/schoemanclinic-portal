import "server-only";

import { createPrivateKey, sign } from "node:crypto";

import { isPushEndpoint } from "@/lib/push/hosts";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";

/**
 * Tells a person's devices there is something new, with Web Push. The push carries no content: the
 * device's service worker (public/sw.js) then asks Clinic Hub what is new, through the person's own
 * session. Signed with the clinic's VAPID key; without one set, nothing is sent. Failures are logged
 * and never stop what triggered them.
 */

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function vapid(): { publicKey: string; key: ReturnType<typeof createPrivateKey>; subject: string } | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  try {
    const point = Buffer.from(publicKey, "base64url");
    if (point.length !== 65 || point[0] !== 4) return null;
    const key = createPrivateKey({
      key: { kty: "EC", crv: "P-256", x: base64url(point.subarray(1, 33)), y: base64url(point.subarray(33, 65)), d: privateKey },
      format: "jwk",
    });
    return { publicKey, key, subject: process.env.VAPID_SUBJECT || "mailto:info@theschoemanclinic.com" };
  } catch {
    return null;
  }
}

function authorisation(endpoint: string, keys: NonNullable<ReturnType<typeof vapid>>): string {
  const header = base64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = base64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: keys.subject }));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key: keys.key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${base64url(signature)}, k=${keys.publicKey}`;
}

export function isPushConfigured(): boolean {
  return vapid() !== null;
}

export async function pushTo(userIds: string[]): Promise<void> {
  const keys = vapid();
  const people = [...new Set(userIds)].filter(Boolean);
  if (!keys || people.length === 0) return;
  try {
    const admin = pendingAdmin(createAdminClient());
    const { data } = await admin.from("push_subscriptions").select("id, endpoint").in("user_id", people).limit(200);
    await Promise.all(
      (data ?? []).map(async (sub) => {
        if (!isPushEndpoint(sub.endpoint)) return;
        try {
          const response = await fetch(sub.endpoint, {
            method: "POST",
            headers: { Authorization: authorisation(sub.endpoint, keys), TTL: "86400", Urgency: "normal", "Content-Length": "0" },
            redirect: "error",
            signal: AbortSignal.timeout(5000),
          });
          // The device unsubscribed or the address expired: forget it.
          if (response.status === 404 || response.status === 410) await admin.from("push_subscriptions").delete().eq("id", sub.id);
          else if (response.ok) await admin.from("push_subscriptions").update({ last_sent_at: new Date().toISOString() }).eq("id", sub.id);
        } catch {
          // A slow or failed push service is not worth more than a log line.
        }
      }),
    );
  } catch {
    console.error("Push notifications not sent.");
  }
}
