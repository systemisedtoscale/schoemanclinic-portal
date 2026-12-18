import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";
import { getConsents } from "@/lib/data/consents";
import { getPortalPatientId } from "@/lib/data/education";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingAdmin } from "@/lib/supabase/pending";
import { encryptWearableToken, tokenBinding } from "@/lib/wearables/crypto";
import { WEARABLE_STATE_COOKIE, WEARABLE_STATE_PATH } from "@/lib/wearables/oauth";
import { getWearableProvider } from "@/lib/wearables/providers";
import { syncConnection } from "@/lib/wearables/sync";

function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * The provider sends the patient back here. The state must match the cookie set when they left, for the
 * same signed-in person, patient and provider, before the code is exchanged. The tokens are encrypted
 * before they are stored and never reach the browser. The first read of their figures happens now.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const back = (outcome: string) => {
    const response = NextResponse.redirect(new URL(`/portal/wearables?${outcome}`, request.url));
    response.cookies.set(WEARABLE_STATE_COOKIE, "", { path: WEARABLE_STATE_PATH, maxAge: 0 });
    return response;
  };
  const provider = getWearableProvider((await params).provider);
  if (!provider) return new NextResponse(null, { status: 404 });

  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.hasPatientView) return NextResponse.redirect(new URL("/login", request.url));

  const search = request.nextUrl.searchParams;
  const [cookieUser, cookiePatient, cookieProvider, cookieNonce, cookieVerifier] = (request.cookies.get(WEARABLE_STATE_COOKIE)?.value ?? "").split(".");
  const state = search.get("state") ?? "";
  if (!cookieNonce || !cookieVerifier || cookieUser !== user.id || cookieProvider !== provider.id || !sameValue(state, cookieNonce)) return back("error=expired");
  if (search.get("error")) return back("error=cancelled");
  const code = search.get("code");
  if (!code) return back("error=failed");

  const patient = await getPortalPatientId();
  if (!patient || !patient.canAct || patient.id !== cookiePatient) return back("error=not-allowed");
  if (!(await getConsents(patient.id)).wearables?.granted) return back("error=consent");

  try {
    const tokens = await provider.exchangeCode(code, cookieVerifier);
    const binding = tokenBinding(patient.id, provider.id);
    const accessEncrypted = encryptWearableToken(tokens.accessToken, binding);
    const refreshEncrypted = encryptWearableToken(tokens.refreshToken, binding);
    const admin = pendingAdmin(createAdminClient());
    const saved = await admin.rpc("save_wearable_connection", {
      _patient: patient.id,
      _provider: provider.id,
      _by: user.id,
      _access_encrypted: accessEncrypted,
      _refresh_encrypted: refreshEncrypted,
      _expires_at: tokens.expiresAt.toISOString(),
      _scope: tokens.scope,
    });
    if (saved.error || !saved.data) {
      console.error("A wearable connection was not saved.");
      return back("error=failed");
    }
    // A provider that sends figures to us (Garmin) marks them with its own id for the person: keep it on
    // the link. If that fails, or the account is already linked to another record, the link is undone.
    if (provider.externalUserId) {
      let kept = false;
      let taken = false;
      try {
        const external = await provider.externalUserId(tokens.accessToken);
        const set = await admin.rpc("set_wearable_external_user", { _connection: saved.data, _external: external });
        kept = !set.error;
        taken = set.error?.code === "23505";
      } catch {
        kept = false;
      }
      if (!kept) {
        await admin.rpc("remove_wearable_connection", { _connection: saved.data });
        // Not when the account is linked to another record: ending Garmin's registration would end that
        // record's link too.
        if (!taken) {
          try {
            await provider.revoke?.(tokens.accessToken);
          } catch {
            // Best effort: the link is already gone on our side.
          }
        }
        return back(taken ? "error=taken" : "error=failed");
      }
    }
    await syncConnection({
      id: saved.data,
      patient_id: patient.id,
      provider: provider.id,
      access_token_encrypted: accessEncrypted,
      refresh_token_encrypted: refreshEncrypted,
      expires_at: tokens.expiresAt.toISOString(),
      synced_through: null,
    });
    return back(`connected=${provider.id}`);
  } catch (error) {
    // The message names the step, never a token or a code.
    console.error(`A wearable connection failed: ${error instanceof Error ? error.constructor.name : "unknown"}.`);
    return back("error=failed");
  }
}
