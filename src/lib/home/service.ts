import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { athleteCity } from "../strava/client";
import { detectHome, roundCoord } from "./detect";
import { placeName } from "./places";

// Kept out of the server actions file on purpose: these take a user id, so they
// must only ever be called by code that has already checked who is signed in.

export type HomeResult = { label: string } | { error: string };

export async function storeHome(userId: string, lat: number, lng: number, label: string): Promise<HomeResult> {
  await db
    .update(schema.users)
    .set({ homeLat: roundCoord(lat), homeLng: roundCoord(lng), homeLabel: label })
    .where(eq(schema.users.id, userId));
  return { label };
}

/** Home is where most rides start. Named from the map in the UK, else from the Strava profile. */
export async function homeFromRides(userId: string, hasStrava: boolean): Promise<HomeResult> {
  const starts = await db
    .select({ startAt: schema.activities.startAt, startLat: schema.activities.startLat, startLng: schema.activities.startLng })
    .from(schema.activities)
    .where(eq(schema.activities.userId, userId));
  const home = detectHome(starts, new Date());
  if (!home) return { error: "Not enough outdoor rides with GPS to tell. Search for your town instead." };
  const label = (await placeName(home.lat, home.lng)) ?? (hasStrava ? await athleteCity(userId) : null) ?? "Where your rides start";
  return storeHome(userId, home.lat, home.lng, label);
}
