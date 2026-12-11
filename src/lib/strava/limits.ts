/**
 * Strava's API limits, and how much of them is left. Pure, so it can be tested.
 *
 * Limits are per application, not per rider: every rider's fetches share one
 * allowance. Strava reports usage on every response as "15-minute,daily" pairs, for
 * all requests (X-RateLimit-*) and for reads (X-ReadRateLimit-*). The 15-minute
 * window resets at :00, :15, :30 and :45, the daily one at midnight UTC.
 * https://developers.strava.com/docs/rate-limits/
 */

export interface Usage {
  /** Requests used and allowed in the current 15 minutes and the current UTC day. */
  shortUsed: number;
  shortLimit: number;
  dayUsed: number;
  dayLimit: number;
  /** When Strava last reported these numbers. */
  seenAt: Date;
  /** Set after a 429: nothing is sent before then. */
  blockedUntil: Date | null;
}

export type Budget =
  | { ok: true; left: number }
  | { ok: false; window: "short" | "day"; until: Date };

/** Kept back so that one rider's long import cannot take the last few requests. */
export const RESERVE = { short: 5, day: 20 };

const QUARTER = 15 * 60_000;

export const quarterStart = (now: Date) => new Date(Math.floor(now.getTime() / QUARTER) * QUARTER);
export const nextQuarter = (now: Date) => new Date(quarterStart(now).getTime() + QUARTER);
export const dayStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
export const nextDay = (now: Date) => new Date(dayStart(now).getTime() + 86_400_000);

/** "100,1000" to [100, 1000]. */
export function parsePair(header: string | null | undefined): [number, number] | null {
  const m = header?.match(/^\s*(\d+)\s*,\s*(\d+)\s*$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * The tighter of the overall and read allowances, from one response's headers.
 * Null when Strava sent none (for example on an error page).
 */
export function usageFromHeaders(get: (name: string) => string | null, now: Date): Omit<Usage, "blockedUntil"> | null {
  const pairs = [
    [parsePair(get("x-ratelimit-usage")), parsePair(get("x-ratelimit-limit"))],
    [parsePair(get("x-readratelimit-usage")), parsePair(get("x-readratelimit-limit"))],
  ].filter((p): p is [[number, number], [number, number]] => p[0] != null && p[1] != null);
  if (!pairs.length) return null;
  const left = ([used, limit]: [[number, number], [number, number]], i: 0 | 1) => limit[i] - used[i];
  const short = pairs.reduce((a, b) => (left(b, 0) < left(a, 0) ? b : a));
  const day = pairs.reduce((a, b) => (left(b, 1) < left(a, 1) ? b : a));
  return { shortUsed: short[0][0], shortLimit: short[1][0], dayUsed: day[0][1], dayLimit: day[1][1], seenAt: now };
}

/** After a 429: wait for whichever window ran out. */
export function blockedAfter429(usage: Omit<Usage, "blockedUntil"> | null, now: Date): Date {
  return usage && usage.dayUsed >= usage.dayLimit ? nextDay(now) : nextQuarter(now);
}

/**
 * Whether `need` more requests can be sent now. Numbers from an earlier window no
 * longer count, so a stale reading never blocks anyone. With no reading at all we
 * have not used the API yet, so there is room.
 */
export function budget(usage: Usage | null, now: Date, need = 1): Budget {
  if (!usage) return { ok: true, left: Infinity };
  if (usage.blockedUntil && usage.blockedUntil > now) {
    return { ok: false, window: usage.blockedUntil.getTime() - now.getTime() > QUARTER ? "day" : "short", until: usage.blockedUntil };
  }
  const short = usage.seenAt >= quarterStart(now) ? usage.shortUsed : 0;
  const day = usage.seenAt >= dayStart(now) ? usage.dayUsed : 0;
  const dayLeft = usage.dayLimit - day - RESERVE.day;
  const shortLeft = usage.shortLimit - short - RESERVE.short;
  if (dayLeft < need) return { ok: false, window: "day", until: nextDay(now) };
  if (shortLeft < need) return { ok: false, window: "short", until: nextQuarter(now) };
  return { ok: true, left: Math.min(dayLeft, shortLeft) };
}

/** Raised instead of calling Strava when the allowance is used up. */
export class StravaLimitError extends Error {
  constructor(
    readonly window: "short" | "day",
    readonly until: Date,
  ) {
    super(`Strava API allowance used up until ${until.toISOString()}`);
    this.name = "StravaLimitError";
  }
}
