import { and, eq, like, or, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { decrypt, encrypt } from "../crypto";
import { blockedAfter429, budget, StravaLimitError, usageFromHeaders, type Budget, type Usage } from "./limits";

export { StravaLimitError } from "./limits";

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
  // The API copy is richer than one uploaded from an export or a ride file, so it replaces it.
  await db
    .delete(schema.activities)
    .where(
      and(
        eq(schema.activities.source, "upload"),
        eq(schema.activities.userId, userId),
        or(
          eq(schema.activities.externalId, `${userId}:${a.id}`),
          and(
            like(schema.activities.externalId, `${userId}:file-%`),
            sql`abs(extract(epoch from ${schema.activities.startAt} - ${row.startAt.toISOString()}::timestamptz)) < 120`,
          ),
        ),
      ),
    );
  const polyline = a.map?.summary_polyline;
  if (polyline && !row.isVirtual) {
    await db
      .insert(schema.activityTracks)
      .values({ activityId: saved.id, polyline })
      .onConflictDoUpdate({ target: schema.activityTracks.activityId, set: { polyline } });
  }
  return true;
}

/** The app's latest reading of its Strava allowance, or null before the first call. */
export async function readUsage(): Promise<Usage | null> {
  const [row] = await db.select().from(schema.stravaUsage).where(eq(schema.stravaUsage.id, "app"));
  return row ?? null;
}

/** Whether `need` more requests can go to Strava now, across all riders. */
export async function stravaBudget(need = 1, now = new Date()): Promise<Budget> {
  return budget(await readUsage(), now, need);
}

async function recordUsage(res: Response, now: Date) {
  const seen = usageFromHeaders((h) => res.headers.get(h), now);
  const blockedUntil = res.status === 429 ? blockedAfter429(seen, now) : null;
  if (!seen && !blockedUntil) return;
  const values = seen
    ? { ...seen, blockedUntil }
    : // No reading yet: Strava's default read allowance, marked as seen long ago so it counts as unused.
      { shortUsed: 0, shortLimit: 100, dayUsed: 0, dayLimit: 1000, seenAt: new Date(0), blockedUntil };
  const set = seen ? values : { blockedUntil };
  await db.insert(schema.stravaUsage).values({ id: "app", ...values }).onConflictDoUpdate({ target: schema.stravaUsage.id, set });
  if (blockedUntil) throw new StravaLimitError(blockedUntil.getTime() - now.getTime() > 15 * 60_000 ? "day" : "short", blockedUntil);
}

async function get<T>(userId: string, path: string): Promise<T> {
  const now = new Date();
  const room = await stravaBudget(1, now);
  if (!room.ok) throw new StravaLimitError(room.window, room.until);
  const res = await fetch(`${API}${path}`, {
    headers: { authorization: `Bearer ${await accessToken(userId)}` },
  });
  await recordUsage(res, now);
  if (!res.ok) throw new Error(`Strava GET ${path.split("?")[0]} failed: ${res.status}`);
  return (await res.json()) as T;
}

/** How far a fetch got. `stoppedAt` is the page to carry on from when the allowance ran out. */
export interface Pulled {
  stored: number;
  seen: Set<number>;
  stoppedAt: { page: number; limit: StravaLimitError } | null;
}

async function pullSince(userId: string, afterMs: number, maxPages: number, firstPage = 1): Promise<Pulled> {
  const after = Math.floor(afterMs / 1000);
  const seen = new Set<number>();
  let stored = 0;
  for (let page = firstPage; page < firstPage + maxPages; page++) {
    let batch: StravaActivity[];
    try {
      batch = await get<StravaActivity[]>(userId, `/athlete/activities?after=${after}&per_page=100&page=${page}`);
    } catch (e) {
      if (e instanceof StravaLimitError) return { stored, seen, stoppedAt: { page, limit: e } };
      throw e;
    }
    for (const a of batch) {
      seen.add(a.id);
      if (await storeActivity(userId, a)) stored++;
    }
    if (batch.length < 100) break;
  }
  return { stored, seen, stoppedAt: null };
}

async function tokenRow(userId: string) {
  const [row] = await db.select().from(schema.stravaTokens).where(eq(schema.stravaTokens.userId, userId));
  return row ?? null;
}

export interface ImportResult {
  stored: number;
  /** Set when the allowance ran out part way: the import can be carried on later. */
  paused: StravaLimitError | null;
}

/**
 * Pull past rides so earlier events can enter the record: the last few years, or
 * everything when years is null. One request per 100 activities. When the app's
 * allowance runs out part way, what was fetched is kept and the import remembers
 * where it stopped, so the rider can carry on later instead of starting again.
 */
export async function importHistory(userId: string, years: number | null = 5, resume = false): Promise<ImportResult> {
  const tok = await tokenRow(userId);
  const carryOn = resume && tok?.importFrom != null;
  const since = carryOn ? tok!.importFrom!.getTime() : years == null ? 0 : Date.now() - years * 365 * 86_400_000;
  const r = await pullSince(userId, since, 90, carryOn ? (tok!.importPage ?? 1) : 1);
  await db
    .update(schema.stravaTokens)
    .set(
      r.stoppedAt
        ? { importFrom: new Date(since), importPage: r.stoppedAt.page }
        : { importFrom: null, importPage: null, lastSyncAt: tok?.lastSyncAt ?? new Date() },
    )
    .where(eq(schema.stravaTokens.userId, userId));
  return { stored: r.stored, paused: r.stoppedAt?.limit ?? null };
}

/** The second-by-second recording of one ride. Fetched when needed and never stored. */
export async function activityStreams<T>(userId: string, activityId: string): Promise<T> {
  return get<T>(userId, `/activities/${activityId}/streams?keys=time,watts,moving,velocity_smooth,grade_smooth&key_by_type=true`);
}

/** The town on the rider's Strava profile, if they have set one. Skipped when the allowance is low. */
export async function athleteCity(userId: string): Promise<string | null> {
  try {
    const a = await get<{ city?: string | null }>(userId, "/athlete");
    return a.city?.trim() || null;
  } catch {
    return null;
  }
}

/** Most single rides fetched by id in one go: changes to older rides the webhook reported. */
const MAX_SINGLE = 20;

/**
 * Fetch the rides added since the last fetch (the last six months the first time),
 * plus any older ride Strava's webhook said had changed. Only ever run because the
 * rider asked. Rides fetched before the allowance ran out are kept, and the fetch
 * picks up from the same point next time.
 */
export async function syncActivities(userId: string): Promise<ImportResult> {
  const tok = await tokenRow(userId);
  const since = tok?.lastSyncAt ? tok.lastSyncAt.getTime() - 86_400_000 : Date.now() - SYNC_DAYS * 86_400_000;
  const r = await pullSince(userId, since, 10);
  let stored = r.stored;
  let paused = r.stoppedAt?.limit ?? null;
  const waiting = (tok?.waitingIds ?? []).filter((id) => !r.seen.has(id));
  const done = new Set<number>(r.seen);
  if (!paused) {
    for (const id of waiting.slice(0, MAX_SINGLE)) {
      try {
        if (await storeActivity(userId, await get<StravaActivity>(userId, `/activities/${id}`))) stored++;
      } catch (e) {
        if (e instanceof StravaLimitError) {
          paused = e;
          break;
        }
        // Deleted or made private since the webhook: nothing to fetch.
      }
      done.add(id);
    }
  }
  await db
    .update(schema.stravaTokens)
    .set({
      waitingIds: (tok?.waitingIds ?? []).filter((id) => !done.has(id)),
      ...(r.stoppedAt ? {} : { lastSyncAt: new Date() }),
    })
    .where(eq(schema.stravaTokens.userId, userId));
  return { stored, paused };
}

/**
 * Strava's webhook says a ride was added or changed. Nothing is fetched: the ride
 * waits until the rider asks for it.
 */
export async function noteWaiting(athleteId: number, activityId: number) {
  await db
    .update(schema.stravaTokens)
    .set({
      waitingIds: sql`(select coalesce(jsonb_agg(distinct v), '[]'::jsonb) from jsonb_array_elements(${schema.stravaTokens.waitingIds} || ${JSON.stringify([activityId])}::jsonb) v)`,
      webhookAt: new Date(),
    })
    .where(
      eq(
        schema.stravaTokens.userId,
        db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.stravaAthleteId, athleteId)),
      ),
    );
}

/** What the rider can do with Strava right now, for the fetch buttons. */
export async function stravaStatus(userId: string, now = new Date()) {
  const [tok, room] = await Promise.all([tokenRow(userId), stravaBudget(1, now)]);
  return {
    connected: tok != null,
    lastSyncAt: tok?.lastSyncAt ?? null,
    waiting: tok?.waitingIds.length ?? 0,
    /** Strava has shown it tells us about this rider's new rides, and told us of none. */
    upToDate: tok?.lastSyncAt != null && tok.webhookAt != null && tok.waitingIds.length === 0,
    importPaused: tok?.importFrom != null,
    budget: room,
  };
}

export type StravaStatus = Awaited<ReturnType<typeof stravaStatus>>;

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
