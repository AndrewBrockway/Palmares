/**
 * Events a rider adds for themselves: charity rides, trail challenges, club
 * runs and anything else the shared calendar does not carry. They are private
 * to the rider who added them. Nothing here is a server action, so every
 * function takes the rider from a caller that has already checked the session.
 */
import { and, eq, isNull, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";

import { OWN_ROUTE, OWN_SOURCE, SURFACES, ownSlug, type OwnEventInput } from "./input";

export * from "./input";

function eventValues(input: OwnEventInput) {
  const finish = input.finish;
  return {
    name: input.name,
    kind: input.kind,
    url: input.url,
    country: input.start.country.toUpperCase(),
    region: input.start.detail.split(",")[0]?.trim() || null,
    startTown: input.start.label,
    lat: input.start.lat,
    lng: input.start.lng,
    finishTown: finish?.label ?? null,
    finishLat: finish?.lat ?? null,
    finishLng: finish?.lng ?? null,
    eventDate: input.date,
    dateConfidence: "confirmed",
    updatedAt: new Date(),
  };
}

const routeValues = (input: OwnEventInput) => ({
  distanceKm: input.distanceKm,
  elevationM: input.elevationM,
  cutoffHours: input.cutoffHours,
  surfaceFactor: SURFACES[input.surface].factor,
});

export async function createOwnEvent(userId: string, input: OwnEventInput): Promise<string> {
  const slug = ownSlug(input.name);
  await db.transaction(async (tx) => {
    const [event] = await tx
      .insert(schema.events)
      .values({ ...eventValues(input), slug, status: "active", ownerId: userId, source: OWN_SOURCE })
      .returning({ id: schema.events.id });
    const [route] = await tx
      .insert(schema.eventRoutes)
      .values({ eventId: event.id, name: OWN_ROUTE, ...routeValues(input) })
      .returning({ id: schema.eventRoutes.id });
    await tx.insert(schema.entries).values({ userId, routeId: route.id, signedUp: input.signedUp });
  });
  return slug;
}

const owned = (userId: string, slug: string) => and(eq(schema.events.slug, slug), eq(schema.events.ownerId, userId));

/** False when the event is not this rider's to change. */
export async function updateOwnEvent(userId: string, slug: string, input: OwnEventInput): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [event] = await tx.update(schema.events).set(eventValues(input)).where(owned(userId, slug)).returning({ id: schema.events.id });
    if (!event) return false;
    await tx.update(schema.eventRoutes).set(routeValues(input)).where(eq(schema.eventRoutes.eventId, event.id));
    return true;
  });
}

export async function deleteOwnEvent(userId: string, slug: string): Promise<boolean> {
  const gone = await db.delete(schema.events).where(owned(userId, slug)).returning({ id: schema.events.id });
  return gone.length > 0;
}

/** Whether this rider may see the event a route belongs to. */
export async function canSeeRoute(userId: string, routeId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: schema.eventRoutes.id })
    .from(schema.eventRoutes)
    .innerJoin(schema.events, eq(schema.events.id, schema.eventRoutes.eventId))
    .where(and(eq(schema.eventRoutes.id, routeId), or(isNull(schema.events.ownerId), eq(schema.events.ownerId, userId))))
    .limit(1);
  return Boolean(row);
}
