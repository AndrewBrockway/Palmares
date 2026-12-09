import type { Ride } from "./readiness/engine";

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
