import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import { listEvents } from "../data";
import { findMatches } from "./match";
import { buildSnapshot, predictionForDistance } from "./snapshot";

type ActivityRow = typeof schema.activities.$inferSelect;
type UserRow = typeof schema.users.$inferSelect;

async function load(userId: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  const activities = await db
    .select()
    .from(schema.activities)
    .where(eq(schema.activities.userId, userId))
    .orderBy(desc(schema.activities.startAt));
  return { user, activities };
}

function snapshotFor(
  user: UserRow,
  activities: ActivityRow[],
  activity: ActivityRow,
  route: typeof schema.eventRoutes.$inferSelect,
  event: typeof schema.events.$inferSelect,
) {
  return buildSnapshot(
    activities,
    activity,
    { ftpWatts: user.ftpWatts, weightKg: user.weightKg },
    {
      distanceKm: route.distanceKm,
      elevationM: route.elevationM,
      cutoffHours: route.cutoffHours,
      maxGradientPct: event.maxGradientPct,
      surfaceFactor: route.surfaceFactor,
    },
  );
}

/**
 * Find rides that look like catalogue events and add them as suggestions. Only new
 * activities are considered: a dismissed or confirmed ride is never re-suggested.
 */
export async function detectParticipations(userId: string, now = new Date()): Promise<number> {
  const { user, activities } = await load(userId);
  if (!user) return 0;
  const known = new Set(
    (
      await db
        .select({ activityId: schema.participations.activityId })
        .from(schema.participations)
        .where(eq(schema.participations.userId, userId))
    ).map((r) => r.activityId),
  );
  const events = await listEvents(userId);
  const candidates = activities.filter((a) => !known.has(a.id));
  const matches = findMatches(candidates, events, now);
  let added = 0;
  for (const m of matches) {
    const activity = candidates.find((a) => a.id === m.activityId)!;
    const event = events.find((e) => e.id === m.eventId)!;
    const route = event.routes.find((r) => r.id === m.routeId)!;
    const { snapshot, grade } = snapshotFor(user, activities, activity, route, event);
    const inserted = await db
      .insert(schema.participations)
      .values({
        userId,
        activityId: activity.id,
        eventId: event.id,
        routeId: route.id,
        routeName: route.name,
        routeDistanceKm: route.distanceKm,
        routeElevationM: route.elevationM,
        status: "suggested",
        source: "auto",
        snapshot,
        grade,
      })
      .onConflictDoNothing()
      .returning({ id: schema.participations.id });
    added += inserted.length;
  }
  return added;
}

/** Add a ride to the record by hand, or move an existing entry to a different route. */
export async function addToRecord(userId: string, activityId: string, routeId: string): Promise<string> {
  const { user, activities } = await load(userId);
  const activity = activities.find((a) => a.id === activityId);
  if (!user || !activity) throw new Error("Activity not found");
  const [route] = await db.select().from(schema.eventRoutes).where(eq(schema.eventRoutes.id, routeId));
  if (!route) throw new Error("Route not found");
  const [event] = await db.select().from(schema.events).where(eq(schema.events.id, route.eventId));
  const { snapshot, grade } = snapshotFor(user, activities, activity, route, event);
  const values = {
    eventId: event.id,
    routeId: route.id,
    routeName: route.name,
    routeDistanceKm: route.distanceKm,
    routeElevationM: route.elevationM,
    status: "confirmed",
    snapshot,
    grade,
    confirmedAt: new Date(),
  };
  const [row] = await db
    .insert(schema.participations)
    .values({ userId, activityId, source: "manual", ...values })
    .onConflictDoUpdate({
      target: [schema.participations.userId, schema.participations.activityId],
      set: values,
    })
    .returning({ id: schema.participations.id });
  return row.id;
}

/**
 * Give a demo ride the time its rider was predicted on the eve, scaled by how the
 * day went, then put it on the record. Without this every demo entry would carry
 * the same grade.
 */
export async function addDemoEntry(userId: string, activityId: string, routeId: string, paceFactor: number) {
  const { user, activities } = await load(userId);
  const activity = activities.find((a) => a.id === activityId);
  const [route] = await db.select().from(schema.eventRoutes).where(eq(schema.eventRoutes.id, routeId));
  if (!user?.isDemo || !activity || !route) return;
  const [event] = await db.select().from(schema.events).where(eq(schema.events.id, route.eventId));
  const predicted = snapshotFor(user, activities, activity, route, event).snapshot.predictedMovingH;
  if (predicted) {
    const hours = predictionForDistance(predicted, route.distanceKm, activity.distanceM / 1000) * paceFactor;
    await db
      .update(schema.activities)
      .set({ movingTimeS: Math.round(hours * 3600), elapsedTimeS: Math.round(hours * 3600 * 1.1) })
      .where(eq(schema.activities.id, activityId));
  }
  await addToRecord(userId, activityId, routeId);
}

export async function setStatus(userId: string, id: string, status: "confirmed" | "dismissed") {
  await db
    .update(schema.participations)
    .set({ status, confirmedAt: status === "confirmed" ? new Date() : null })
    .where(and(eq(schema.participations.id, id), eq(schema.participations.userId, userId)));
}

export type RecordEntry = Awaited<ReturnType<typeof listRecord>>[number];

export async function listRecord(userId: string, statuses: string[] = ["confirmed", "suggested"]) {
  return db
    .select({
      p: schema.participations,
      event: {
        id: schema.events.id,
        slug: schema.events.slug,
        name: schema.events.name,
        country: schema.events.country,
        region: schema.events.region,
        relatedProRace: schema.events.relatedProRace,
      },
      activity: {
        id: schema.activities.id,
        source: schema.activities.source,
        externalId: schema.activities.externalId,
        name: schema.activities.name,
        startAt: schema.activities.startAt,
        movingTimeS: schema.activities.movingTimeS,
        elapsedTimeS: schema.activities.elapsedTimeS,
        distanceM: schema.activities.distanceM,
        elevationGainM: schema.activities.elevationGainM,
        avgWatts: schema.activities.avgWatts,
        weightedAvgWatts: schema.activities.weightedAvgWatts,
        hasPowerMeter: schema.activities.hasPowerMeter,
        avgHeartRate: schema.activities.avgHeartRate,
      },
    })
    .from(schema.participations)
    .innerJoin(schema.events, eq(schema.participations.eventId, schema.events.id))
    .innerJoin(schema.activities, eq(schema.participations.activityId, schema.activities.id))
    .where(and(eq(schema.participations.userId, userId), inArray(schema.participations.status, statuses)))
    .orderBy(desc(schema.activities.startAt));
}

/** Long outdoor rides not yet in the record, for adding by hand. */
export async function unlinkedLongRides(userId: string, minKm = 60) {
  const { activities } = await load(userId);
  const linked = new Set(
    (
      await db
        .select({ activityId: schema.participations.activityId, status: schema.participations.status })
        .from(schema.participations)
        .where(eq(schema.participations.userId, userId))
    )
      .filter((r) => r.status !== "dismissed")
      .map((r) => r.activityId),
  );
  return activities.filter((a) => !a.isVirtual && a.distanceM >= minKm * 1000 && !linked.has(a.id)).slice(0, 100);
}
