import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { buildAtlas } from "./cells";

export async function loadAtlas(userId: string) {
  const tracks = await db
    .select({ polyline: schema.activityTracks.polyline, startAt: schema.activities.startAt })
    .from(schema.activityTracks)
    .innerJoin(schema.activities, eq(schema.activityTracks.activityId, schema.activities.id))
    .where(eq(schema.activities.userId, userId));
  return buildAtlas(tracks);
}
