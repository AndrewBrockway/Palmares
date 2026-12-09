import { haversineKm } from "../readiness/engine";

/** The parts of an activity the matcher needs. */
export interface MatchActivity {
  id: string;
  startAt: Date;
  distanceM: number;
  isVirtual: boolean;
  sportType: string;
  startLat: number | null;
  startLng: number | null;
  endLat: number | null;
  endLng: number | null;
}

export interface MatchEvent {
  id: string;
  lat: number;
  lng: number;
  eventDate: string | null;
  routes: { id: string; distanceKm: number }[];
}

export interface Match {
  activityId: string;
  eventId: string;
  routeId: string;
  /** Lower is better: how far the ride is from a clean fit. */
  misfit: number;
  nearestKm: number;
  distanceRatio: number;
}

export const MATCH = {
  /** Start or finish must be this close to the event's listed location. Point to point
   * events (Paris-Roubaix starts in Busigny, finishes in Roubaix) match on the finish. */
  maxKm: 30,
  /** Ridden distance as a share of the route distance. */
  minRatio: 0.85,
  maxRatio: 1.2,
  /** Events recur at about the same time each year, so the ride's day of year must be
   * this close to the catalogue date, whichever year the catalogue lists. */
  maxDayOfYearGap: 28,
  outdoorSports: ["Ride", "GravelRide"],
};

const dayOfYear = (d: Date) =>
  Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86_400_000);

export function dayOfYearGap(a: Date, b: Date): number {
  const diff = Math.abs(dayOfYear(a) - dayOfYear(b));
  return Math.min(diff, 365 - diff);
}

/** Best event and route for one activity, or null. */
export function matchActivity(a: MatchActivity, events: MatchEvent[]): Match | null {
  if (a.isVirtual || !MATCH.outdoorSports.includes(a.sportType) || a.startLat == null || a.startLng == null) {
    return null;
  }
  let best: Match | null = null;
  for (const e of events) {
    if (e.eventDate && dayOfYearGap(a.startAt, new Date(`${e.eventDate}T12:00:00Z`)) > MATCH.maxDayOfYearGap) continue;
    const fromStart = haversineKm(a.startLat, a.startLng, e.lat, e.lng);
    const fromEnd = a.endLat != null && a.endLng != null ? haversineKm(a.endLat, a.endLng, e.lat, e.lng) : Infinity;
    const nearestKm = Math.min(fromStart, fromEnd);
    if (nearestKm > MATCH.maxKm) continue;
    for (const r of e.routes) {
      const ratio = a.distanceM / 1000 / r.distanceKm;
      if (ratio < MATCH.minRatio || ratio > MATCH.maxRatio) continue;
      const misfit = Math.abs(ratio - 1) + nearestKm / 100;
      if (!best || misfit < best.misfit) {
        best = { activityId: a.id, eventId: e.id, routeId: r.id, misfit, nearestKm, distanceRatio: ratio };
      }
    }
  }
  return best;
}

export function findMatches(activities: MatchActivity[], events: MatchEvent[], now: Date): Match[] {
  return activities
    .filter((a) => a.startAt.getTime() < now.getTime())
    .map((a) => matchActivity(a, events))
    .filter((m): m is Match => m !== null);
}
