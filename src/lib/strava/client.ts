import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";

const API = "https://www.strava.com/api/v3";
const OAUTH = "https://www.strava.com/oauth";
const CYCLING = new Set(["Ride", "VirtualRide", "GravelRide", "MountainBikeRide"]);
const SYNC_DAYS = 180;

export function stravaConfigured(): boolean {
  return Boolean(process.env.STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET);
}

/** Public base URL. APP_URL wins; on Vercel we fall back to the stable production domain. */
export const appUrl = () =>
  process.env.APP_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");

export function authorizeUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: process.env.STRAVA_CLIENT_ID!,
    redirect_uri: `${appUrl()}/api/strava/callback`,
    response_type: "code",
    approval_prompt: "auto",
    scope: "read,activity:read",
    state,
  });
  return `${OAUTH}/authorize?${q}`;
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number; firstname?: string; lastname?: string; weight?: number | null };
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${OAUTH}/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.STRAVA_CLIENT_ID,
      client_secret: process.env.STRAVA_CLIENT_SECRET,
      ...body,
    }),
  });
  if (!res.ok) throw new Error(`Strava token request failed: ${res.status}`);
  return (await res.json()) as TokenResponse;
}

export const exchangeCode = (code: string) =>
  tokenRequest({ code, grant_type: "authorization_code" });

export async function saveTokens(userId: string, t: TokenResponse, scope?: string) {
  const values = {
    userId,
    accessTokenEnc: encrypt(t.access_token),
    refreshTokenEnc: encrypt(t.refresh_token),
    expiresAt: new Date(t.expires_at * 1000),
    ...(scope ? { scope } : {}),
  };
  await db
    .insert(schema.stravaTokens)
    .values(values)
    .onConflictDoUpdate({ target: schema.stravaTokens.userId, set: values });
}

async function accessToken(userId: string): Promise<string> {
  const [row] = await db
    .select()
    .from(schema.stravaTokens)
    .where(eq(schema.stravaTokens.userId, userId))
    .limit(1);
  if (!row) throw new Error("No Strava connection for user");
  if (row.expiresAt.getTime() - Date.now() > 60_000) return decrypt(row.accessTokenEnc);
  const fresh = await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: decrypt(row.refreshTokenEnc),
  });
  await saveTokens(userId, fresh);
  return fresh.access_token;
}

/** Subset of Strava's SummaryActivity that we keep. */
export interface StravaActivity {
  id: number;
  name: string;
  sport_type: string;
  start_date: string;
  moving_time: number;
  elapsed_time: number;
  distance: number;
  total_elevation_gain: number;
  average_watts?: number;
  weighted_average_watts?: number;
  device_watts?: boolean;
  average_heartrate?: number;
  kilojoules?: number;
  /** [lat, lng], or empty for indoor rides. */
  start_latlng?: number[] | null;
  end_latlng?: number[] | null;
  max_watts?: number;
  commute?: boolean;
  map?: { summary_polyline?: string | null } | null;
}

const lat = (p?: number[] | null) => (p && p.length === 2 ? p[0] : null);
const lng = (p?: number[] | null) => (p && p.length === 2 ? p[1] : null);

export function mapActivity(userId: string, a: StravaActivity) {
  if (!CYCLING.has(a.sport_type)) return null; // e-bikes and other sports are not counted
  return {
    userId,
    source: "strava",
    externalId: String(a.id),
    name: a.name,
    sportType: a.sport_type,
    isVirtual: a.sport_type === "VirtualRide",
    startAt: new Date(a.start_date),
    movingTimeS: a.moving_time,
    elapsedTimeS: a.elapsed_time,
    distanceM: a.distance,
    elevationGainM: a.total_elevation_gain ?? 0,
    avgWatts: a.average_watts ?? null,
    weightedAvgWatts: a.weighted_average_watts ?? null,
    // device_watts is false when Strava estimated the power, which is too rough to trust.
    hasPowerMeter: a.device_watts === true,
    avgHeartRate: a.average_heartrate ?? null,
    kilojoules: a.kilojoules ?? null,
    startLat: lat(a.start_latlng),
    startLng: lng(a.start_latlng),
    endLat: lat(a.end_latlng),
    endLng: lng(a.end_latlng),
    maxWatts: a.device_watts === true ? (a.max_watts ?? null) : null,
    isCommute: a.commute === true,
  };
}

async function storeActivity(userId: string, a: StravaActivity): Promise<boolean> {
  const row = mapActivity(userId, a);
  if (!row) return false;
  const update: Partial<typeof row> = { ...row };
  delete update.userId;
  delete update.source;
  delete update.externalId;
  const [saved] = await db
    .insert(schema.activities)
    .values(row)
    .onConflictDoUpdate({
      target: [schema.activities.source, schema.activities.externalId],
      set: update,
    })
    .returning({ id: schema.activities.id });
  // The API copy is richer than one uploaded from an export file, so it replaces it.
  await db
    .delete(schema.activities)
    .where(and(eq(schema.activities.source, "upload"), eq(schema.activities.externalId, `${userId}:${a.id}`)));
  const polyline = a.map?.summary_polyline;
  if (polyline && !row.isVirtual) {
    await db
      .insert(schema.activityTracks)
      .values({ activityId: saved.id, polyline })
      .onConflictDoUpdate({ target: schema.activityTracks.activityId, set: { polyline } });
  }
  return true;
}

async function get<T>(userId: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { authorization: `Bearer ${await accessToken(userId)}` },
  });
  if (!res.ok) throw new Error(`Strava GET ${path.split("?")[0]} failed: ${res.status}`);
  return (await res.json()) as T;
}

async function pullSince(userId: string, afterMs: number, maxPages: number): Promise<number> {
  const after = Math.floor(afterMs / 1000);
  let stored = 0;
  for (let page = 1; page <= maxPages; page++) {
    const batch = await get<StravaActivity[]>(
      userId,
      `/athlete/activities?after=${after}&per_page=100&page=${page}`,
    );
    for (const a of batch) if (await storeActivity(userId, a)) stored++;
    if (batch.length < 100) break;
  }
  return stored;
}

/**
 * Pull past rides so earlier events can enter the record: the last few years, or
 * everything when years is null. About one request per 100 activities, well inside
 * Strava's rate limits for a single rider.
 */
export async function importHistory(userId: string, years: number | null = 5): Promise<number> {
  const since = years == null ? 0 : Date.now() - years * 365 * 86_400_000;
  const stored = await pullSince(userId, since, 90);
  await db
    .update(schema.stravaTokens)
    .set({ lastSyncAt: new Date() })
    .where(eq(schema.stravaTokens.userId, userId));
  return stored;
}

/** The second-by-second recording of one ride. Fetched when needed and never stored. */
export async function activityStreams<T>(userId: string, activityId: string): Promise<T> {
  return get<T>(userId, `/activities/${activityId}/streams?keys=time,watts,moving,velocity_smooth,grade_smooth&key_by_type=true`);
}

/** The town on the rider's Strava profile, if they have set one. */
export async function athleteCity(userId: string): Promise<string | null> {
  try {
    const a = await get<{ city?: string | null }>(userId, "/athlete");
    return a.city?.trim() || null;
  } catch {
    return null;
  }
}

/** Pull recent rides. Incremental after the first sync. */
export async function syncActivities(userId: string): Promise<number> {
  const [tok] = await db
    .select({ lastSyncAt: schema.stravaTokens.lastSyncAt })
    .from(schema.stravaTokens)
    .where(eq(schema.stravaTokens.userId, userId));
  const since = tok?.lastSyncAt
    ? tok.lastSyncAt.getTime() - 86_400_000
    : Date.now() - SYNC_DAYS * 86_400_000;
  const stored = await pullSince(userId, since, 10);
  await db
    .update(schema.stravaTokens)
    .set({ lastSyncAt: new Date() })
    .where(eq(schema.stravaTokens.userId, userId));
  return stored;
}

export async function syncOne(userId: string, activityId: number) {
  await storeActivity(userId, await get<StravaActivity>(userId, `/activities/${activityId}`));
}

export async function deleteActivity(activityId: number) {
  await db
    .delete(schema.activities)
    .where(and(eq(schema.activities.source, "strava"), eq(schema.activities.externalId, String(activityId))));
}

/** Strava requires that we remove an athlete's data when they revoke access. */
export async function deleteAthlete(athleteId: number) {
  await db.delete(schema.users).where(eq(schema.users.stravaAthleteId, athleteId));
}

export async function deauthorize(userId: string) {
  try {
    const token = await accessToken(userId);
    await fetch(`${OAUTH}/deauthorize`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
  } catch {
    // Best effort: local data is removed regardless.
  }
}
