import type { Ride } from "./readiness/engine";
import { encodePolyline, type Point } from "./atlas/polyline";

/** Small deterministic PRNG so the demo rider is identical on every run. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DemoRide extends Ride {
  name: string;
  externalId: string;
  sportType: string;
  isCommute?: boolean;
  maxWatts?: number;
  /** Where the ride starts when it is not from home, as [lat, lng]. */
  away?: Point;
}

export const DEMO_RIDER = {
  displayName: "Demo rider",
  weightKg: 78,
  homeLat: 53.48,
  homeLng: -2.24,
  homeLabel: "Manchester",
};

/**
 * A keen club rider: about 6 to 8 hours a week, a midweek turbo session,
 * a weekend ride that has been getting longer, with power on every ride.
 */
export function demoRides(now: Date, weeks = 18): DemoRide[] {
  const rand = mulberry32(42);
  const rides: DemoRide[] = [];
  const ftp = 235;
  const day = 86_400_000;
  const push = (
    daysBack: number,
    name: string,
    hours: number,
    kmh: number,
    climbPerKm: number,
    intensity: number,
    virtual: boolean,
  ) => {
    const start = new Date(now.getTime() - daysBack * day);
    start.setUTCHours(virtual ? 18 : 8, 30, 0, 0);
    const distanceKm = hours * kmh;
    const np = ftp * intensity;
    rides.push({
      name,
      externalId: `demo-${daysBack}-${virtual ? "v" : "o"}`,
      sportType: virtual ? "VirtualRide" : "Ride",
      startAt: start,
      movingTimeS: Math.round(hours * 3600),
      distanceM: Math.round(distanceKm * 1000),
      elevationGainM: Math.round(distanceKm * climbPerKm),
      weightedAvgWatts: Math.round(np),
      avgWatts: Math.round(np * 0.9),
      hasPowerMeter: true,
      isVirtual: virtual,
    });
  };

  for (let w = weeks - 1; w >= 0; w--) {
    const progress = (weeks - 1 - w) / (weeks - 1); // 0 oldest, 1 this week
    const base = w * 7;
    // Tuesday turbo
    if (rand() > 0.15) {
      push(base + 5, "Zwift: sweet spot", 1 + rand() * 0.25, 33, 6, 0.86 + rand() * 0.06, true);
    }
    // Thursday evening loop
    if (rand() > 0.3) {
      push(base + 3, "Evening loop", 1.2 + rand() * 0.4, 25, 11, 0.74 + rand() * 0.06, false);
    }
    // Weekend long ride, growing from about 2.5 h to 4.5 h
    const longHours = 2.5 + progress * 2 + (rand() - 0.5) * 0.5;
    push(base + 1, "Weekend club ride", longHours, 22.5 + rand(), 13 + rand() * 4, 0.7 + rand() * 0.04, false);
    // Occasional Sunday spin
    if (rand() > 0.6) {
      push(base, "Recovery spin", 1, 24, 5, 0.55, false);
    }
  }
  return rides.filter((r) => r.startAt.getTime() < now.getTime());
}

const AWAY: { name: string; at: Point; climbPerKm: number }[] = [
  { name: "Lakes weekend", at: [54.43, -2.96], climbPerKm: 21 },
  { name: "Dales loop", at: [54.07, -2.28], climbPerKm: 17 },
  { name: "Snowdonia day", at: [53.09, -3.8], climbPerKm: 19 },
  { name: "Mallorca training camp", at: [39.87, 3.02], climbPerKm: 16 },
];

/**
 * The year and a half before the recent block: enough history for the atlas, the
 * rider type and a year in review. Kept apart from demoRides so the readiness
 * numbers for the recent block never shift.
 */
export function demoHistory(now: Date, fromWeek = 18, toWeek = 100): DemoRide[] {
  const rand = mulberry32(7);
  const day = 86_400_000;
  const rides: DemoRide[] = [];
  const push = (daysBack: number, tag: string, r: Partial<DemoRide> & { name: string; hours: number; kmh: number; climbPerKm: number; hour: number }) => {
    const start = new Date(now.getTime() - daysBack * day);
    start.setUTCHours(r.hour, 15, 0, 0);
    const km = r.hours * r.kmh;
    const virtual = r.sportType === "VirtualRide";
    const np = 150 + rand() * 40;
    rides.push({
      name: r.name,
      externalId: `demo-h${daysBack}-${tag}`,
      sportType: r.sportType ?? "Ride",
      startAt: start,
      movingTimeS: Math.round(r.hours * 3600),
      distanceM: Math.round(km * 1000),
      elevationGainM: Math.round(km * r.climbPerKm),
      weightedAvgWatts: Math.round(np),
      avgWatts: Math.round(np * 0.9),
      hasPowerMeter: true,
      isVirtual: virtual,
      isCommute: r.isCommute,
      away: r.away,
      maxWatts: Math.round(620 + rand() * 260),
    });
  };
  for (let w = fromWeek; w < toWeek; w++) {
    const base = w * 7;
    const month = new Date(now.getTime() - base * day).getUTCMonth();
    const winter = month <= 1 || month >= 10;
    if (rand() < (winter ? 0.85 : 0.35)) {
      push(base + 5, "v", { name: "Zwift: tempo", hours: 0.9 + rand() * 0.4, kmh: 33, climbPerKm: 6, hour: 18, sportType: "VirtualRide" });
    }
    // A few weeks of riding to work, there and back.
    if (!winter && rand() < 0.15) {
      for (const d of [3, 4, 5]) {
        push(base + d, "am", { name: "Morning commute", hours: 0.42, kmh: 22, climbPerKm: 7, hour: 7, isCommute: true });
        push(base + d, "pm", { name: "Evening commute", hours: 0.45, kmh: 21, climbPerKm: 7, hour: 17, isCommute: true });
      }
    }
    if (rand() < (winter ? 0.55 : 0.9)) {
      const trip = !winter && rand() < 0.14 ? AWAY[Math.floor(rand() * AWAY.length)] : null;
      push(base + 1, "w", {
        name: trip?.name ?? "Weekend club ride",
        hours: (winter ? 2 : 2.8) + rand() * 1.6,
        kmh: 22 + rand() * 1.5,
        climbPerKm: trip?.climbPerKm ?? 12 + rand() * 4,
        hour: 8,
        away: trip?.at,
      });
    }
    if (!winter && rand() < 0.25) {
      push(base + 2, "g", { name: "Gravel explore", hours: 1.5 + rand(), kmh: 18, climbPerKm: 14, hour: 9, sportType: "GravelRide" });
    }
  }
  return rides.filter((r) => r.startAt.getTime() < now.getTime());
}

/** The parts of a catalogue event the demo needs to invent a ride at it. */
export interface DemoEvent {
  id: string;
  name: string;
  lat: number;
  lng: number;
  country: string;
  kind: string;
  eventDate: string | null;
  ownerId?: string | null;
  routes: { id: string; distanceKm: number; elevationM: number | null }[];
}

export interface DemoEventRide extends DemoRide {
  routeId: string;
  /** Ridden time as a share of the time predicted on the eve: under 1 is a good day. */
  paceFactor: number;
}

const PACE = [1.06, 0.99, 1.1, 0.95, 1.02, 0.9, 1, 0.96, 1.15];

/**
 * Past editions of catalogue events for the demo rider to have ridden, so the
 * palmarès has something in it: mostly the nearest to home, plus a trip or two
 * abroad. They sit before the recent training block, so today's readiness
 * numbers are the same with or without them.
 */
export function demoEventRides(events: DemoEvent[], now: Date, fromWeek = 18, toWeek = 96): DemoEventRide[] {
  const day = 86_400_000;
  const newest = now.getTime() - fromWeek * 7 * day;
  const oldest = now.getTime() - toWeek * 7 * day;
  const rand = mulberry32(11);
  const km = (e: DemoEvent) => Math.hypot((e.lat - DEMO_RIDER.homeLat) * 111, (e.lng - DEMO_RIDER.homeLng) * 111 * Math.cos((e.lat * Math.PI) / 180));
  const editions = events
    .filter((e) => !e.ownerId && e.eventDate && e.routes.some((r) => r.distanceKm >= 50 && r.distanceKm <= 220))
    .flatMap((e) =>
      [0, 1, 2, 3].map((yearsBack) => {
        const at = new Date(`${e.eventDate}T07:30:00Z`);
        at.setUTCFullYear(at.getUTCFullYear() - yearsBack);
        return { e, at };
      }),
    )
    .filter((x) => x.at.getTime() > oldest && x.at.getTime() < newest)
    .sort((a, b) => km(a.e) - km(b.e) || a.at.getTime() - b.at.getTime());
  const picked: typeof editions = [];
  const take = (pool: typeof editions, count: number, once = false) => {
    for (const x of pool) {
      if (count <= 0) break;
      if (once && picked.some((p) => p.e.id === x.e.id)) continue;
      if (picked.some((p) => Math.abs(p.at.getTime() - x.at.getTime()) < 21 * day)) continue;
      picked.push(x);
      count--;
    }
  };
  take(editions.filter((x) => x.e.country !== "GB"), 2, true);
  take(editions.filter((x) => x.e.country === "GB"), 7);
  take(editions, 9 - picked.length);
  picked.sort((a, b) => a.at.getTime() - b.at.getTime());
  return picked.map(({ e, at }, i) => {
    // The rider has been stepping up: shorter routes at first, longer ones lately.
    const want = 95 + (70 * i) / Math.max(1, picked.length - 1);
    const route = e.routes
      .filter((r) => r.distanceKm >= 50 && r.distanceKm <= 220)
      .reduce((a, b) => (Math.abs(b.distanceKm - want) < Math.abs(a.distanceKm - want) ? b : a));
    const distanceKm = route.distanceKm * (0.99 + rand() * 0.04);
    const hours = distanceKm / 23;
    const np = 160 + rand() * 25;
    return {
      name: e.name,
      externalId: `demo-e${at.toISOString().slice(0, 10)}`,
      sportType: e.kind === "gravel" ? "GravelRide" : "Ride",
      startAt: at,
      movingTimeS: Math.round(hours * 3600),
      distanceM: Math.round(distanceKm * 1000),
      elevationGainM: Math.round(route.elevationM ?? distanceKm * 14),
      weightedAvgWatts: Math.round(np),
      avgWatts: Math.round(np * 0.9),
      hasPowerMeter: true,
      isVirtual: false,
      away: [e.lat, e.lng] as Point,
      maxWatts: Math.round(640 + rand() * 200),
      routeId: route.id,
      paceFactor: PACE[i % PACE.length],
    };
  });
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * A made-up GPS line for a demo ride: a wobbly loop through the start, or a straight
 * run to work and back for commutes. Null for indoor rides.
 */
export function demoTrack(r: DemoRide, home: Point = [DEMO_RIDER.homeLat, DEMO_RIDER.homeLng]): string | null {
  if (r.isVirtual) return null;
  const [lat0, lng0] = r.away ?? home;
  const kmPerLat = 111.2;
  const kmPerLng = 111.2 * Math.cos((lat0 * Math.PI) / 180);
  const km = r.distanceM / 1000;
  if (r.isCommute) {
    const work: Point = [lat0 + (km * 0.62) / kmPerLat, lng0 + (km * 0.62) / kmPerLng];
    const out: Point[] = Array.from({ length: 13 }, (_, i) => [lat0 + ((work[0] - lat0) * i) / 12, lng0 + ((work[1] - lng0) * i) / 12]);
    return encodePolyline(r.startAt.getUTCHours() < 12 ? out : out.reverse());
  }
  const rand = mulberry32(hash(r.externalId));
  const bearing = rand() * 2 * Math.PI;
  const radius = (km / (2 * Math.PI)) * 0.8;
  const p1 = rand() * 6.28;
  const p2 = rand() * 6.28;
  const cx = Math.sin(bearing) * radius;
  const cy = Math.cos(bearing) * radius;
  const n = Math.max(24, Math.round(km * 1.5));
  const points: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = bearing + Math.PI + (2 * Math.PI * i) / n;
    const wobble = 1 + 0.2 * (Math.sin(3 * a + p1) - Math.sin(3 * (bearing + Math.PI) + p1)) + 0.1 * (Math.sin(5 * a + p2) - Math.sin(5 * (bearing + Math.PI) + p2));
    const x = cx + Math.sin(a) * radius * wobble;
    const y = cy + Math.cos(a) * radius * wobble;
    points.push([lat0 + y / kmPerLat, lng0 + x / kmPerLng]);
  }
  return encodePolyline(points);
}
