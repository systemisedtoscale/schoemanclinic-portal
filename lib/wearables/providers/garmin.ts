import "server-only";

import { getWearableProviderEnv } from "@/lib/env";
import type { DailyReading, TokenSet, WearableProvider } from "@/lib/wearables/providers/types";
import { asRecord, isNumber, ProviderAuthError, providerFetch } from "@/lib/wearables/providers/types";

// Garmin Connect Developer Program, OAuth 2.0 with PKCE (Garmin's "OAuth2.0 PKCE Specification").
const AUTHORISE_URL = "https://connect.garmin.com/oauth2Confirm";
const TOKEN_URL = "https://connectapi.garmin.com/di-oauth2-service/oauth/token";
const API = "https://apis.garmin.com/wellness-api/rest";
// Garmin's scope is fixed for the app; what the person shares is chosen on Garmin's consent screen.
const SCOPE = "garmin";
// Garmin suggests refreshing at least 10 minutes early; the daily run already refreshes 10 minutes early,
// so the token is treated as ending 10 minutes sooner than Garmin says.
const EARLY_MS = 10 * 60 * 1000;

function credentials() {
  const env = getWearableProviderEnv("garmin");
  if (!env) throw new Error("Garmin is not set up.");
  return env;
}

async function tokens(body: Record<string, string>): Promise<TokenSet> {
  const response = await providerFetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  if (response.status === 400 || response.status === 401) throw new ProviderAuthError("Garmin refused the link.");
  if (!response.ok) throw new Error("Garmin did not answer.");
  const json = asRecord(await response.json());
  const accessToken = json.access_token;
  const refreshToken = json.refresh_token;
  const expiresIn = json.expires_in;
  if (typeof accessToken !== "string" || typeof refreshToken !== "string" || !isNumber(expiresIn)) throw new Error("Garmin sent an unexpected answer.");
  return {
    accessToken,
    refreshToken,
    expiresAt: new Date(Date.now() + expiresIn * 1000 - EARLY_MS),
    scope: typeof json.scope === "string" ? json.scope : SCOPE,
  };
}

export const garmin: WearableProvider = {
  id: "garmin",
  label: "Garmin",
  pushOnly: true,
  authorisationUrl(state, codeChallenge) {
    const { clientId, redirectUri } = credentials();
    return `${AUTHORISE_URL}?${new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      redirect_uri: redirectUri,
      state,
    })}`;
  },
  exchangeCode(code, codeVerifier) {
    const { clientId, clientSecret, redirectUri } = credentials();
    return tokens({ grant_type: "authorization_code", client_id: clientId, client_secret: clientSecret, code, code_verifier: codeVerifier, redirect_uri: redirectUri });
  },
  refresh(refreshToken) {
    const { clientId, clientSecret } = credentials();
    return tokens({ grant_type: "refresh_token", client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken });
  },
  // Garmin sends the figures to /api/wearables/garmin/push when the watch syncs. The daily run only keeps
  // the token fresh, so the link can be ended from Clinic Hub when the patient disconnects.
  async fetchReadings() {
    return [];
  },
  async externalUserId(accessToken) {
    const response = await providerFetch(`${API}/user/id`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (response.status === 401) throw new ProviderAuthError("Garmin refused the link.");
    if (!response.ok) throw new Error("Garmin did not answer.");
    const id = asRecord(await response.json()).userId;
    if (typeof id !== "string" || !id || id.length > 200) throw new Error("Garmin sent an unexpected answer.");
    return id;
  },
  // Garmin requires this call when a person disconnects outside Garmin Connect.
  async revoke(accessToken) {
    await providerFetch(`${API}/user/registration`, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } });
  },
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What one push from Garmin holds: the figures for each Garmin user, and the users who withdrew. */
export type GarminPush = { readings: Map<string, DailyReading[]>; withdrawn: Set<string> };

/**
 * Turns a push from Garmin's Health API into Clinic Hub's daily figures, grouped by Garmin's user id.
 * Summaries Clinic Hub does not use are ignored; anything missing or odd is left out.
 */
export function mapGarminPush(body: unknown): GarminPush {
  const json = asRecord(body);
  const readings = new Map<string, DailyReading[]>();
  const withdrawn = new Set<string>();
  const list = (key: string) => (Array.isArray(json[key]) ? (json[key] as unknown[]).map(asRecord) : []);
  const add = (user: unknown, metric: DailyReading["metric"], value: unknown, day: unknown) => {
    if (typeof user !== "string" || !user || user.length > 200) return;
    if (!isNumber(value) || typeof day !== "string" || !DAY.test(day)) return;
    const held = readings.get(user) ?? [];
    held.push({ metric, value, measuredOn: day });
    readings.set(user, held);
  };

  for (const d of list("dailies")) {
    add(d.userId, "steps", d.steps, d.calendarDate);
    add(d.userId, "resting_heart_rate", d.restingHeartRateInBeatsPerMinute, d.calendarDate);
    if (isNumber(d.moderateIntensityDurationInSeconds) || isNumber(d.vigorousIntensityDurationInSeconds)) {
      const seconds = (isNumber(d.moderateIntensityDurationInSeconds) ? d.moderateIntensityDurationInSeconds : 0) + (isNumber(d.vigorousIntensityDurationInSeconds) ? d.vigorousIntensityDurationInSeconds : 0);
      add(d.userId, "active_minutes", Math.round(seconds / 60), d.calendarDate);
    }
  }
  for (const s of list("sleeps")) {
    const parts = [s.deepSleepDurationInSeconds, s.lightSleepDurationInSeconds, s.remSleepInSeconds].filter(isNumber);
    const asleep = parts.length ? parts.reduce((a, b) => a + b, 0) : s.durationInSeconds;
    if (isNumber(asleep)) add(s.userId, "sleep_minutes", Math.round(asleep / 60), s.calendarDate);
    add(s.userId, "sleep_score", asRecord(s.overallSleepScore).value, s.calendarDate);
  }
  for (const h of list("hrv")) add(h.userId, "hrv_ms", h.lastNightAvg, h.calendarDate);
  for (const p of list("pulseox")) {
    const values = Object.values(asRecord(p.timeOffsetSpo2Values)).filter(isNumber);
    if (values.length) add(p.userId, "spo2_percent", Math.round(values.reduce((a, b) => a + b, 0) / values.length), p.calendarDate);
  }
  for (const u of list("userMetrics")) add(u.userId, "vo2_max", u.vo2Max, u.calendarDate);

  for (const d of list("deregistrations")) if (typeof d.userId === "string" && d.userId) withdrawn.add(d.userId);
  // A person who takes away Health sharing on Garmin's side has, in effect, withdrawn this link.
  for (const p of list("userPermissionsChange")) {
    const permissions = Array.isArray(p.permissions) ? p.permissions : [];
    if (typeof p.userId === "string" && p.userId && !permissions.includes("HEALTH_EXPORT")) withdrawn.add(p.userId);
  }
  return { readings, withdrawn };
}
