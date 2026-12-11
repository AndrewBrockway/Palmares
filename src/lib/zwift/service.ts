import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { activityStreams, StravaLimitError } from "../strava/client";
import { MODEL } from "../readiness/engine";
import { demoWatts, secondsOfPower, type Mode, type Streams, type WorkoutOptions } from "./workout";

export type ActivityRow = typeof schema.activities.$inferSelect;

export async function rideFor(userId: string, id: string): Promise<ActivityRow | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [a] = await db
    .select()
    .from(schema.activities)
    .where(and(eq(schema.activities.id, id), eq(schema.activities.userId, userId)));
  return a ?? null;
}

/** Rides we can build a workout from: we need the recording, which uploads do not have. */
export const hasRecording = (a: { source: string; movingTimeS: number }) =>
  (a.source === "strava" || a.source === "demo") && a.movingTimeS >= 20 * 60;

export type Power =
  | { ok: true; watts: number[]; source: "meter" | "estimate" | "demo" }
  | { ok: false; reason: string };

export async function powerFor(a: ActivityRow, weightKg: number | null): Promise<Power> {
  if (a.source === "demo") {
    const seed = a.startAt.getTime() / 86_400_000;
    return { ok: true, watts: demoWatts(a.movingTimeS, a.avgWatts ?? 150, Math.floor(seed)), source: "demo" };
  }
  if (a.source !== "strava") return { ok: false, reason: "This ride came from an uploaded file, which has no second-by-second recording." };
  try {
    const streams = await activityStreams<Streams>(a.userId, a.externalId);
    const power = secondsOfPower(streams, (weightKg ?? 75) + MODEL.bikeKg);
    if (!power) return { ok: false, reason: "Strava has no power, speed or gradient recording for this ride." };
    return { ok: true, watts: power.watts, source: power.measured ? "meter" : "estimate" };
  } catch (e) {
    if (e instanceof StravaLimitError) {
      const at = e.window === "day" ? "midnight UTC" : `${e.until.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
      return { ok: false, reason: `Palmarès has used the allowance Strava gives it for fetching recordings, which every rider shares. Try again after ${at}.` };
    }
    console.error("[zwift streams]", e instanceof Error ? e.message : e);
    return { ok: false, reason: "Strava did not return the recording for this ride. Try again in a few minutes." };
  }
}

const MODES: Mode[] = ["full", "hardest", "scaled"];
const LENGTHS = [45, 60, 90, 120];

export function readOptions(q: { mode?: string; minutes?: string }): WorkoutOptions {
  const mode = MODES.includes(q.mode as Mode) ? (q.mode as Mode) : "hardest";
  const minutes = LENGTHS.includes(Number(q.minutes)) ? Number(q.minutes) : 60;
  return { mode, minutes };
}

export const WORKOUT_LENGTHS = LENGTHS;

export function workoutName(a: { name: string }, o: WorkoutOptions): string {
  const kind = o.mode === "full" ? "full ride" : o.mode === "hardest" ? `hardest ${o.minutes} min` : `in ${o.minutes} min`;
  return `${a.name.slice(0, 60)} (${kind})`;
}
