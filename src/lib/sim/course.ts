/**
 * Turns a recorded or planned route into a course that can be ridden on screen:
 * evenly spaced points with smoothed elevation and gradient, and a timeline of
 * where a rider holding a given power would be at each moment. No browser or
 * database code here, so it can be tested on its own.
 */

export interface RawPoint {
  lat: number;
  lng: number;
  /** Metres above sea level, when the file carries it. */
  ele: number | null;
}

export interface Course {
  /** Evenly spaced along the route, SIM.stepM apart. */
  lat: number[];
  lng: number[];
  ele: number[];
  /** Gradient in percent from each point to the next. */
  grade: number[];
  stepM: number;
  distanceM: number;
  climbM: number;
}

export const SIM = {
  stepM: 25,
  /** Elevation is averaged over this distance to take the noise out of GPS and terrain data. */
  smoothM: 200,
  maxGradePct: 25,
  /** Riders freewheel and brake downhill rather than accelerate for ever. */
  maxSpeedMs: 20,
  minSpeedMs: 1.2,
  bikeKg: 9,
  rolling: 0.005,
  /** Drag area in m2 times air density, halved. */
  drag: 0.5 * 1.2 * 0.32,
  drivetrain: 0.97,
  maxPoints: 40_000,
} as const;

const RAD = Math.PI / 180;

export function metresBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = (bLat - aLat) * RAD;
  const dLng = (bLng - aLng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const y = Math.sin((bLng - aLng) * RAD) * Math.cos(bLat * RAD);
  const x = Math.cos(aLat * RAD) * Math.sin(bLat * RAD) - Math.sin(aLat * RAD) * Math.cos(bLat * RAD) * Math.cos((bLng - aLng) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/**
 * Track, route or course points from a GPX file. Reads the text directly so it
 * copes with files from any device, namespaces and all.
 */
export function parseGpx(xml: string): { name: string | null; points: RawPoint[] } {
  const points: RawPoint[] = [];
  // Prefer the recorded track, then a planned route, then loose waypoints.
  const tag = /<trkpt[\s>]/i.test(xml) ? "trkpt" : /<rtept[\s>]/i.test(xml) ? "rtept" : "wpt";
  const re = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "gi");
  for (let m = re.exec(xml); m && points.length < 400_000; m = re.exec(xml)) {
    const lat = Number(/\blat\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1]);
    const lng = Number(/\blon\s*=\s*["']([^"']+)["']/i.exec(m[1])?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const eleText = m[2] ? /<ele>\s*([-\d.eE+]+)\s*<\/ele>/i.exec(m[2])?.[1] : undefined;
    const ele = eleText != null ? Number(eleText) : NaN;
    points.push({ lat, lng, ele: Number.isFinite(ele) ? ele : null });
  }
  const rawName = /<(?:trk|rte|metadata)>[\s\S]*?<name>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/name>/i.exec(xml)?.[1]?.trim();
  return { name: rawName ? rawName.slice(0, 80) : null, points };
}

/** True when enough of the points carry elevation to trust it. */
export const hasElevation = (points: RawPoint[]) => points.filter((p) => p.ele != null).length > points.length * 0.9;

/** Points SIM.stepM apart along the route. Elevation is left for the caller to fill when the file has none. */
export function resample(points: RawPoint[], stepM: number = SIM.stepM): RawPoint[] {
  const clean = points.filter((p, i) => i === 0 || p.lat !== points[i - 1].lat || p.lng !== points[i - 1].lng);
  if (clean.length < 2) return [];
  const out: RawPoint[] = [{ ...clean[0] }];
  let carried = 0;
  for (let i = 1; i < clean.length && out.length < SIM.maxPoints; i++) {
    const a = clean[i - 1];
    const b = clean[i];
    const len = metresBetween(a.lat, a.lng, b.lat, b.lng);
    // A jump of several kilometres between samples is a paused device, not riding.
    if (len > 5000) { carried = 0; continue; }
    let at = stepM - carried;
    while (at <= len && out.length < SIM.maxPoints) {
      const f = at / len;
      out.push({
        lat: a.lat + (b.lat - a.lat) * f,
        lng: a.lng + (b.lng - a.lng) * f,
        ele: a.ele != null && b.ele != null ? a.ele + (b.ele - a.ele) * f : null,
      });
      at += stepM;
    }
    carried = len - (at - stepM);
  }
  return out;
}

function smooth(xs: number[], window: number): number[] {
  const half = Math.max(1, Math.floor(window / 2));
  const sums = [0];
  for (const x of xs) sums.push(sums[sums.length - 1] + x);
  return xs.map((_, i) => {
    const lo = Math.max(0, i - half);
    const hi = Math.min(xs.length - 1, i + half);
    return (sums[hi + 1] - sums[lo]) / (hi - lo + 1);
  });
}

/** Evenly spaced points, each with an elevation, into a course. */
export function buildCourse(points: { lat: number; lng: number; ele: number }[], stepM: number = SIM.stepM): Course | null {
  if (points.length < 4) return null;
  const ele = smooth(points.map((p) => p.ele), SIM.smoothM / stepM);
  const grade = ele.map((e, i) => {
    const next = ele[Math.min(i + 1, ele.length - 1)];
    return Math.max(-SIM.maxGradePct, Math.min(SIM.maxGradePct, ((next - e) / stepM) * 100));
  });
  let climbM = 0;
  for (let i = 1; i < ele.length; i++) climbM += Math.max(0, ele[i] - ele[i - 1]);
  return { lat: points.map((p) => p.lat), lng: points.map((p) => p.lng), ele, grade, stepM, distanceM: (points.length - 1) * stepM, climbM };
}

/** Power needed to hold a speed on a gradient. */
function wattsAt(speedMs: number, gradePct: number, totalKg: number): number {
  const slope = gradePct / 100;
  return ((totalKg * 9.81 * (slope + SIM.rolling) + SIM.drag * speedMs * speedMs) * speedMs) / SIM.drivetrain;
}

/** Steady speed a rider holds on a gradient at a given power, capped for descents. */
export function speedFor(watts: number, gradePct: number, totalKg: number): number {
  let lo: number = SIM.minSpeedMs;
  let hi: number = SIM.maxSpeedMs;
  if (wattsAt(hi, gradePct, totalKg) <= watts) return hi;
  if (wattsAt(lo, gradePct, totalKg) >= watts) return lo;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (wattsAt(mid, gradePct, totalKg) > watts) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

export interface Timeline {
  /** Seconds from the start at which the rider reaches each course point. */
  at: number[];
  /** Speed in m/s over the stretch after each point. */
  speed: number[];
  totalS: number;
}

export function buildTimeline(course: Course, watts: number, riderKg: number): Timeline {
  const total = riderKg + SIM.bikeKg;
  const at = [0];
  const speed: number[] = [];
  for (let i = 0; i < course.grade.length - 1; i++) {
    const v = speedFor(watts, course.grade[i], total);
    speed.push(v);
    at.push(at[i] + course.stepM / v);
  }
  speed.push(speed.at(-1) ?? SIM.minSpeedMs);
  return { at, speed, totalS: at.at(-1) ?? 0 };
}

export interface Moment {
  lat: number;
  lng: number;
  ele: number;
  gradePct: number;
  speedMs: number;
  distanceM: number;
  bearing: number;
  /** Position along the course, as a fractional point index. */
  index: number;
}

/** Where the rider is a number of seconds into the ride. */
export function momentAt(course: Course, timeline: Timeline, seconds: number): Moment {
  const last = course.lat.length - 1;
  const t = Math.max(0, Math.min(timeline.totalS, seconds));
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (timeline.at[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = timeline.at[hi] - timeline.at[lo];
  const f = span > 0 ? (t - timeline.at[lo]) / span : 0;
  const mix = (xs: number[]) => xs[lo] + (xs[hi] - xs[lo]) * f;
  // Look a little way up the road so the heading does not twitch on every bend.
  const ahead = Math.min(last, lo + 6);
  const behind = Math.max(0, ahead - 6);
  return {
    lat: mix(course.lat),
    lng: mix(course.lng),
    ele: mix(course.ele),
    gradePct: course.grade[lo],
    speedMs: timeline.speed[lo],
    distanceM: (lo + f) * course.stepM,
    bearing: bearingBetween(course.lat[behind], course.lng[behind], course.lat[ahead], course.lng[ahead]),
    index: lo + f,
  };
}

/** How hard a stretch is, in the colours a roadbook gives a gradient. */
export function gradeBand(gradePct: number): "down" | "easy" | "steady" | "hard" | "steep" {
  if (gradePct < -1) return "down";
  if (gradePct < 3) return "easy";
  if (gradePct < 6) return "steady";
  if (gradePct < 9) return "hard";
  return "steep";
}
