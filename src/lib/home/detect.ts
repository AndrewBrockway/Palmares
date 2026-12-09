/**
 * Works out where a rider lives from where their rides start: the busiest patch of
 * about 5 km over the last two years. Strava already hides starts inside a rider's
 * privacy zone, so the answer is town-level by design.
 */
export interface Start {
  startAt: Date;
  startLat: number | null;
  startLng: number | null;
}

export const DETECT = { days: 730, minRides: 5, cellDeg: 0.05 } as const;

export function detectHome(rides: Start[], now: Date): { lat: number; lng: number; rides: number } | null {
  const from = now.getTime() - DETECT.days * 86_400_000;
  const cells = new Map<string, { lat: number; lng: number; n: number }>();
  for (const r of rides) {
    if (r.startLat == null || r.startLng == null || r.startAt.getTime() < from) continue;
    const key = `${Math.round(r.startLat / DETECT.cellDeg)},${Math.round(r.startLng / DETECT.cellDeg)}`;
    const c = cells.get(key) ?? { lat: 0, lng: 0, n: 0 };
    c.lat += r.startLat;
    c.lng += r.startLng;
    c.n++;
    cells.set(key, c);
  }
  let best: { lat: number; lng: number; n: number } | null = null;
  for (const c of cells.values()) if (!best || c.n > best.n) best = c;
  if (!best || best.n < DETECT.minRides) return null;
  return { lat: roundCoord(best.lat / best.n), lng: roundCoord(best.lng / best.n), rides: best.n };
}

/** About a kilometre: precise enough for distances, vague enough not to be an address. */
export const roundCoord = (v: number) => Math.round(v * 100) / 100;
