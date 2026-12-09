import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { db, schema } from "./db";
import {
  assessRoute,
  computeMetrics,
  haversineKm,
  type Assessment,
  type Ride,
  type RiderMetrics,
  type RiderSettings,
} from "./readiness/engine";
import type { User } from "./session";

export type EventRow = typeof schema.events.$inferSelect;
export type RouteRow = typeof schema.eventRoutes.$inferSelect;
export type ActivityRow = typeof schema.activities.$inferSelect;
export type EventWithRoutes = EventRow & { routes: RouteRow[] };

export interface RiderContext {
  user: User;
  activities: ActivityRow[];
  rides: Ride[];
  metrics: RiderMetrics;
  settings: RiderSettings;
  now: Date;
}

export async function riderContext(user: User, now = new Date()): Promise<RiderContext> {
  const activities = await db
    .select()
    .from(schema.activities)
    .where(eq(schema.activities.userId, user.id))
    .orderBy(desc(schema.activities.startAt));
  const settings = { ftpWatts: user.ftpWatts, weightKg: user.weightKg };
  return {
    user,
    activities,
    rides: activities,
    metrics: computeMetrics(activities, settings, now),
    settings,
    now,
  };
}

/** The shared catalogue, plus the events this rider added for themselves. */
const visibleTo = (userId: string | null | undefined) =>
  userId ? or(isNull(schema.events.ownerId), eq(schema.events.ownerId, userId)) : isNull(schema.events.ownerId);

export async function listEvents(userId?: string | null): Promise<EventWithRoutes[]> {
  const events = await db.select().from(schema.events).where(visibleTo(userId)).orderBy(asc(schema.events.eventDate));
  const routes = await db.select().from(schema.eventRoutes).orderBy(asc(schema.eventRoutes.distanceKm));
  const byEvent = new Map<string, RouteRow[]>();
  for (const r of routes) byEvent.set(r.eventId, [...(byEvent.get(r.eventId) ?? []), r]);
  return events.map((e) => ({ ...e, routes: byEvent.get(e.id) ?? [] }));
}

export async function getEvent(slug: string, userId?: string | null): Promise<EventWithRoutes | null> {
  const [event] = await db.select().from(schema.events).where(and(eq(schema.events.slug, slug), visibleTo(userId))).limit(1);
  if (!event) return null;
  const routes = await db
    .select()
    .from(schema.eventRoutes)
    .where(eq(schema.eventRoutes.eventId, event.id))
    .orderBy(asc(schema.eventRoutes.distanceKm));
  return { ...event, routes };
}

export { EVENT_KINDS } from "./events/kinds";

export async function entryRouteIds(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ routeId: schema.entries.routeId })
    .from(schema.entries)
    .where(eq(schema.entries.userId, userId));
  return new Set(rows.map((r) => r.routeId));
}

/** Route id to whether the rider has signed up, for every route they are aiming at. */
export async function entryStatus(userId: string): Promise<Map<string, boolean>> {
  const rows = await db
    .select({ routeId: schema.entries.routeId, signedUp: schema.entries.signedUp })
    .from(schema.entries)
    .where(eq(schema.entries.userId, userId));
  return new Map(rows.map((r) => [r.routeId, r.signedUp]));
}

export const eventDate = (e: EventRow) => (e.eventDate ? new Date(`${e.eventDate}T07:00:00Z`) : null);

export const isUpcoming = (e: EventRow, now: Date) => {
  const d = eventDate(e);
  return !d || d.getTime() >= now.getTime() - 86_400_000;
};

export function assessRouteFor(ctx: RiderContext, event: EventRow, route: RouteRow): Assessment {
  return assessRoute(
    ctx.rides,
    ctx.metrics,
    ctx.settings,
    {
      distanceKm: route.distanceKm,
      elevationM: route.elevationM,
      cutoffHours: route.cutoffHours,
      maxGradientPct: event.maxGradientPct,
      surfaceFactor: route.surfaceFactor,
    },
    eventDate(event),
    ctx.now,
  );
}

export interface ScoredRoute {
  route: RouteRow;
  assessment: Assessment;
}

export interface ScoredEvent {
  event: EventWithRoutes;
  routes: ScoredRoute[];
  /** The route we would point this rider at: the biggest one within reach. */
  pick: ScoredRoute | null;
  distanceFromHomeKm: number | null;
}

const RANK = { comfortable: 0, stretch: 1, epic: 2, beyond: 3 } as const;

export function scoreEvent(ctx: RiderContext, event: EventWithRoutes): ScoredEvent {
  const routes = event.routes.map((route) => ({ route, assessment: assessRouteFor(ctx, event, route) }));
  // Routes are sorted shortest first. Prefer the longest route that is a stretch or better.
  const reachable = routes.filter((r) => RANK[r.assessment.challenge] <= 1);
  const pick = reachable.at(-1) ?? routes[0] ?? null;
  const { homeLat, homeLng } = ctx.user;
  return {
    event,
    routes,
    pick,
    distanceFromHomeKm:
      homeLat != null && homeLng != null
        ? Math.round(haversineKm(homeLat, homeLng, event.lat, event.lng))
        : null,
  };
}

/**
 * Suggestions: upcoming active events with a route that is a real but reachable
 * challenge, nearest first when we know where the rider lives.
 */
export function suggest(scored: ScoredEvent[], now: Date, limit = 6): ScoredEvent[] {
  return scored
    .filter((s) => s.event.status === "active" && s.event.eventDate && isUpcoming(s.event, now))
    .filter((s) => s.pick && RANK[s.pick.assessment.challenge] <= 2)
    .sort((a, b) => {
      const ra = RANK[a.pick!.assessment.challenge] === 1 ? 0 : 1; // stretch goals first
      const rb = RANK[b.pick!.assessment.challenge] === 1 ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return (a.distanceFromHomeKm ?? 1e9) - (b.distanceFromHomeKm ?? 1e9);
    })
    .slice(0, limit);
}
