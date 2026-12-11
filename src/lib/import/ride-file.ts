/**
 * One ride from a GPX or FIT file, summarised the way Strava summarises it. Pure, so
 * it can run in the browser: the file itself is never uploaded, only this summary
 * and a simplified line of the route.
 */
import { encodePolyline, type Point } from "../atlas/polyline";
import { metresBetween } from "../sim/course";

export interface TrackPoint {
  /** Milliseconds since 1970, or null when the file has no times. */
  t: number | null;
  lat: number | null;
  lng: number | null;
  ele: number | null;
  watts: number | null;
  hr: number | null;
}

export interface RideSummary {
  name: string;
  sportType: "Ride" | "VirtualRide" | "GravelRide" | "MountainBikeRide";
  startAt: string;
  movingTimeS: number;
  elapsedTimeS: number;
  distanceM: number;
  elevationGainM: number;
  avgWatts: number | null;
  weightedAvgWatts: number | null;
  maxWatts: number | null;
  avgHeartRate: number | null;
  startLat: number | null;
  startLng: number | null;
  endLat: number | null;
  endLng: number | null;
  /** Encoded like Strava's summary line, at most a few hundred points. */
  polyline: string | null;
}

export const RIDE_FILE = {
  /** Gaps longer than this are stops, not riding. */
  maxGapS: 30,
  /** Slower than this is standing still. */
  movingMs: 0.8,
  /** Climbing is counted once the road has risen this much, which ignores GPS noise. */
  climbStepM: 3,
  maxLinePoints: 400,
};

/** Normalised power: the fourth-power mean of 30 second rolling averages of second-by-second power. */
export function normalisedPower(points: TrackPoint[]): number | null {
  const timed = points.filter((p) => p.t != null);
  if (timed.length < 2 || !timed.some((p) => p.watts != null)) return null;
  const start = timed[0].t!;
  const seconds = Math.round((timed[timed.length - 1].t! - start) / 1000);
  if (seconds < 20 * 60 || seconds > 48 * 3600) return null;
  const perSecond = new Float64Array(seconds + 1);
  let j = 0;
  for (let s = 0; s <= seconds; s++) {
    while (j + 1 < timed.length && timed[j + 1].t! <= start + s * 1000) j++;
    const gap = (start + s * 1000 - timed[j].t!) / 1000;
    perSecond[s] = gap <= RIDE_FILE.maxGapS ? (timed[j].watts ?? 0) : 0;
  }
  let sum = 0;
  let total4 = 0;
  let n = 0;
  for (let s = 0; s <= seconds; s++) {
    sum += perSecond[s];
    if (s >= 30) sum -= perSecond[s - 30];
    if (s >= 29) {
      total4 += (sum / 30) ** 4;
      n++;
    }
  }
  return n ? Math.round((total4 / n) ** 0.25) : null;
}

/** A few hundred evenly spaced points of the route, encoded. */
export function routeLine(points: TrackPoint[]): string | null {
  const placed = points.filter((p): p is TrackPoint & { lat: number; lng: number } => p.lat != null && p.lng != null);
  if (placed.length < 2) return null;
  const step = Math.max(1, Math.ceil(placed.length / RIDE_FILE.maxLinePoints));
  const line: Point[] = placed.filter((_, i) => i % step === 0).map((p) => [p.lat, p.lng]);
  const last = placed[placed.length - 1];
  if (line[line.length - 1][0] !== last.lat || line[line.length - 1][1] !== last.lng) line.push([last.lat, last.lng]);
  return encodePolyline(line);
}

/** Distance, time, climbing and power from the points alone. */
export function summariseTrack(points: TrackPoint[], name: string, sportType: RideSummary["sportType"] = "Ride"): RideSummary | null {
  const placed = points.filter((p) => p.lat != null && p.lng != null);
  const timed = points.filter((p) => p.t != null);
  if (placed.length < 2 || timed.length < 2) return null;
  let distanceM = 0;
  let movingS = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const d = a.lat != null && a.lng != null && b.lat != null && b.lng != null ? metresBetween(a.lat, a.lng, b.lat, b.lng) : 0;
    distanceM += d;
    if (a.t != null && b.t != null) {
      const dt = (b.t - a.t) / 1000;
      if (dt > 0 && dt <= RIDE_FILE.maxGapS && d / dt >= RIDE_FILE.movingMs) movingS += dt;
    }
  }
  let gain = 0;
  let anchor: number | null = null;
  for (const p of points) {
    if (p.ele == null) continue;
    if (anchor == null || p.ele < anchor) anchor = p.ele;
    else if (p.ele - anchor >= RIDE_FILE.climbStepM) {
      gain += p.ele - anchor;
      anchor = p.ele;
    }
  }
  const watts = points.map((p) => p.watts).filter((w): w is number => w != null);
  const hrs = points.map((p) => p.hr).filter((h): h is number => h != null && h > 0);
  const first = placed[0];
  const last = placed[placed.length - 1];
  return {
    name,
    sportType,
    startAt: new Date(timed[0].t!).toISOString(),
    movingTimeS: Math.round(movingS),
    elapsedTimeS: Math.round((timed[timed.length - 1].t! - timed[0].t!) / 1000),
    distanceM: Math.round(distanceM),
    elevationGainM: Math.round(gain),
    avgWatts: watts.length ? Math.round(watts.reduce((a, b) => a + b, 0) / watts.length) : null,
    weightedAvgWatts: normalisedPower(points),
    maxWatts: watts.length ? Math.max(...watts) : null,
    avgHeartRate: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
    startLat: first.lat,
    startLng: first.lng,
    endLat: last.lat,
    endLng: last.lng,
    polyline: routeLine(points),
  };
}

const num = (s: string | undefined) => (s != null && s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : null);

/** The track points of a GPX file, with times, height, power and heart rate where recorded. */
export function parseGpxTrack(xml: string): { name: string | null; type: string | null; points: TrackPoint[] } {
  const name = xml.match(/<trk>[\s\S]*?<name>([^<]*)<\/name>/)?.[1]?.trim() || xml.match(/<name>([^<]*)<\/name>/)?.[1]?.trim() || null;
  const type = xml.match(/<trk>[\s\S]*?<type>([^<]*)<\/type>/)?.[1]?.trim() ?? null;
  const points: TrackPoint[] = [];
  for (const m of xml.matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g)) {
    const attrs = m[1];
    const body = m[2] ?? "";
    const lat = num(attrs.match(/\blat="([^"]+)"/)?.[1]);
    const lng = num(attrs.match(/\blon="([^"]+)"/)?.[1]);
    const time = body.match(/<time>([^<]+)<\/time>/)?.[1];
    const t = time ? Date.parse(time) : NaN;
    points.push({
      t: Number.isFinite(t) ? t : null,
      lat,
      lng,
      ele: num(body.match(/<ele>([^<]+)<\/ele>/)?.[1]),
      watts: num(body.match(/<(?:\w+:)?power>([^<]+)<\/(?:\w+:)?power>/)?.[1]),
      hr: num(body.match(/<(?:\w+:)?hr>([^<]+)<\/(?:\w+:)?hr>/)?.[1]),
    });
  }
  return { name, type, points };
}

export function gpxRide(xml: string, fallbackName: string): RideSummary | { error: string } {
  const gpx = parseGpxTrack(xml);
  if (!gpx.points.length) return { error: "That GPX file has no recorded track. A planned route has no times, so it cannot count as a ride." };
  if (!gpx.points.some((p) => p.t != null)) return { error: "That GPX file has no times in it, so it looks like a planned route rather than a ride you rode." };
  const type = gpx.type?.toLowerCase() ?? "";
  if (type && /run|walk|hike|swim/.test(type)) return { error: "That file is not a bike ride." };
  const sport = type.includes("gravel") ? "GravelRide" : type.includes("mountain") ? "MountainBikeRide" : "Ride";
  return summariseTrack(gpx.points, gpx.name ?? fallbackName, sport) ?? { error: "That file has too little in it to count as a ride." };
}

/** The parts of a parsed FIT file we read. Field names follow the FIT profile. */
export interface FitData {
  sessions?: {
    sport?: string;
    sub_sport?: string;
    start_time?: Date | string;
    total_distance?: number;
    total_timer_time?: number;
    total_elapsed_time?: number;
    total_ascent?: number;
    avg_power?: number;
    normalized_power?: number;
    max_power?: number;
    avg_heart_rate?: number;
  }[];
  records?: {
    timestamp?: Date | string;
    position_lat?: number;
    position_long?: number;
    enhanced_altitude?: number;
    altitude?: number;
    power?: number;
    heart_rate?: number;
  }[];
}

const SUB: Record<string, RideSummary["sportType"]> = {
  virtual_activity: "VirtualRide",
  indoor_cycling: "VirtualRide",
  gravel_cycling: "GravelRide",
  mountain: "MountainBikeRide",
};

/** A FIT file's own session totals where it has them, the points where it does not. */
export function fitRide(fit: FitData, fallbackName: string): RideSummary | { error: string } {
  const s = fit.sessions?.[0];
  if (s?.sport && s.sport !== "cycling") return { error: "That file is not a bike ride." };
  const time = (v: Date | string | undefined) => (v == null ? null : new Date(v).getTime());
  const points: TrackPoint[] = (fit.records ?? []).map((r) => {
    const placed = typeof r.position_lat === "number" && typeof r.position_long === "number" && Math.abs(r.position_lat) <= 90 && Math.abs(r.position_long) <= 180;
    return {
      t: time(r.timestamp),
      lat: placed ? r.position_lat! : null,
      lng: placed ? r.position_long! : null,
      ele: r.enhanced_altitude ?? r.altitude ?? null,
      watts: r.power ?? null,
      hr: r.heart_rate ?? null,
    };
  });
  const indoor = !points.some((p) => p.lat != null);
  const sport = SUB[s?.sub_sport ?? ""] ?? (indoor ? "VirtualRide" : "Ride");
  const fromTrack = indoor ? null : summariseTrack(points, fallbackName, sport);
  const start = time(s?.start_time) ?? points.find((p) => p.t != null)?.t ?? null;
  if (!start || (!fromTrack && !s?.total_distance)) return { error: "That file has too little in it to count as a ride." };
  const timed = points.filter((p) => p.t != null);
  const watts = points.map((p) => p.watts).filter((w): w is number => w != null);
  return {
    name: fallbackName,
    sportType: sport,
    startAt: new Date(start).toISOString(),
    movingTimeS: Math.round(s?.total_timer_time ?? fromTrack?.movingTimeS ?? 0),
    elapsedTimeS: Math.round(s?.total_elapsed_time ?? fromTrack?.elapsedTimeS ?? (timed.length > 1 ? (timed[timed.length - 1].t! - timed[0].t!) / 1000 : 0)),
    distanceM: Math.round(s?.total_distance ?? fromTrack?.distanceM ?? 0),
    elevationGainM: Math.round(s?.total_ascent ?? fromTrack?.elevationGainM ?? 0),
    avgWatts: s?.avg_power != null ? Math.round(s.avg_power) : watts.length ? Math.round(watts.reduce((a, b) => a + b, 0) / watts.length) : null,
    weightedAvgWatts: s?.normalized_power != null ? Math.round(s.normalized_power) : normalisedPower(points),
    maxWatts: s?.max_power ?? (watts.length ? Math.max(...watts) : null),
    avgHeartRate: s?.avg_heart_rate != null ? Math.round(s.avg_heart_rate) : fromTrack?.avgHeartRate ?? null,
    startLat: fromTrack?.startLat ?? null,
    startLng: fromTrack?.startLng ?? null,
    endLat: fromTrack?.endLat ?? null,
    endLng: fromTrack?.endLng ?? null,
    polyline: fromTrack?.polyline ?? null,
  };
}
