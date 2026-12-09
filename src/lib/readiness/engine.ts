/**
 * Readiness engine. Pure, deterministic functions: no I/O, no ML.
 *
 * The model compares what an event demands (distance, climbing, cutoff) with what the
 * rider has recently shown they can do. Every constant is a documented rule of thumb,
 * kept here so it can be tuned against real outcomes later.
 */

/** Bump when the scoring changes, so stored snapshots say which model produced them. */
export const MODEL_VERSION = "2026.12-cobbles";

export const MODEL = {
  /** 100 m of climbing costs about the same time as this many flat km. */
  climbKmPer100m: 1.5,
  /** Riegel-style fatigue exponent: time grows slightly faster than distance. */
  fatigueExponent: 1.07,
  /**
   * Feed stops, queues and faff, as a share of moving time. It grows with the length
   * of the day: about 12% for a 3 hour ride, 21% for 6.5 hours, capped at 25%.
   * Calibrated on one Paris-Roubaix Challenge (6h38m moving, 8h16m elapsed).
   */
  stopsBase: 0.05,
  stopsPerHour: 0.025,
  stopsMin: 0.08,
  stopsMax: 0.25,
  ctlDays: 42,
  atlDays: 7,
  /** Lookbacks */
  recentDays: 56,
  /**
   * Long-ride memory. A long ride counts in full for this many days, then its credit
   * fades linearly to half at enduranceFadeDays and drops out after that.
   */
  enduranceFullDays: 28,
  enduranceFadeDays: 112,
  weeklyAvgDays: 42,
  predictionDays: 120,
  ftpDays: 90,
  /** Targets as a fraction of event demand that count as "fully prepared". */
  longRideTarget: 0.7,
  climbDayTarget: 0.6,
  weeklyClimbTarget: 0.6,
  /** Event training stress per hour at sportive pace (IF about 0.74). */
  eventTssPerHour: 55,
  /** A rider is comfortable when CTL is at least event TSS divided by this. */
  ctlDivisor: 5.5,
  weights: { endurance: 0.35, climbing: 0.3, fitness: 0.35 },
  /** Sustainable weekly progression used for projections and plans. */
  weeklyLongRideGrowth: 0.08,
  weeklyCtlGain: 2.5,
  taperWeeks: 2,
  /** Ceilings on what one build can add, however many weeks are available. */
  maxLongRideGrowth: 1.75,
  maxCtlGain: 25,
  /** Days longer than this are epic for anyone, whatever the numbers say. */
  epicElapsedHours: 12,
  /** Climbing assumed when a route publishes none, in metres per km. */
  assumedClimbPerKm: 12,
  /**
   * Indoor distance counts for less: trainer rides have no stops, wind, braking or
   * freewheeling, so virtual speeds run well ahead of what the same rider does outdoors.
   */
  virtualDistanceFactor: 0.8,
  bikeKg: 9,
} as const;

export interface Ride {
  startAt: Date;
  movingTimeS: number;
  distanceM: number;
  elevationGainM: number;
  avgWatts?: number | null;
  weightedAvgWatts?: number | null;
  hasPowerMeter?: boolean;
  isVirtual?: boolean;
}

export interface RiderSettings {
  ftpWatts?: number | null;
  weightKg?: number | null;
}

export interface RouteDemand {
  distanceKm: number;
  elevationM: number | null;
  cutoffHours: number | null;
  maxGradientPct?: number | null;
  /**
   * Time multiplier for rough surfaces (cobbles, gravel). 1 is smooth tarmac. A
   * Paris-Roubaix route with 30 cobbled sectors is about 1.14.
   */
  surfaceFactor?: number | null;
  /** True when elevationM was filled in by us because the organiser publishes none. */
  elevationAssumed?: boolean;
}

export interface RiderMetrics {
  rideCount: number;
  ftpWatts: number | null;
  ftpSource: "setting" | "estimated" | "none";
  ctl: number;
  atl: number;
  form: number;
  longestRideKm: number;
  longestRideHours: number;
  /** Longest ride in the last 8 weeks in effort km (distance plus climbing equivalent). */
  longestEffortKm: number;
  /** Long-ride credit in effort km, with older rides faded rather than dropped. */
  enduranceCreditKm: number;
  biggestClimbDayM: number;
  weeklyHours: number;
  weeklyClimbM: number;
  weeklyKm: number;
}

export type Band = "ready" | "on-track" | "work-to-do" | "big-stretch";
export type Challenge = "comfortable" | "stretch" | "epic" | "beyond";

export interface Gap {
  key: "endurance" | "climbing" | "fitness" | "cutoff" | "steep" | "data";
  severity: "info" | "warn" | "critical";
  message: string;
}

export interface Prediction {
  movingHours: number;
  elapsedHours: number;
  confidence: "high" | "medium" | "low";
  basedOnRides: number;
}

export interface Readiness {
  score: number;
  band: Band;
  components: { endurance: number; climbing: number; fitness: number };
  prediction: Prediction | null;
  requiredCtl: number;
  eventEffortKm: number;
  gaps: Gap[];
}

const DAY_MS = 86_400_000;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/**
 * Share of a target achieved, 0 to 100. Convex on purpose: having half of what an
 * event needs leaves a rider much less than half ready.
 */
const pct = (have: number, need: number) =>
  need <= 0 ? 100 : clamp(Math.pow(have / need, 1.5) * 100, 0, 100);
const daysAgo = (d: Date, now: Date) => (now.getTime() - d.getTime()) / DAY_MS;
const round1 = (x: number) => Math.round(x * 10) / 10;

export function effortKm(distanceKm: number, elevationM: number | null): number {
  return distanceKm + ((elevationM ?? 0) / 100) * MODEL.climbKmPer100m;
}

/** What a route demands in effort km, including any rough-surface penalty. */
export function demandEffortKm(d: RouteDemand): number {
  return effortKm(d.distanceKm, d.elevationM) * (d.surfaceFactor ?? 1);
}

/** Elapsed time as a multiple of moving time, for a day of this length. */
export function elapsedFactor(movingHours: number): number {
  return 1 + clamp(MODEL.stopsBase + MODEL.stopsPerHour * movingHours, MODEL.stopsMin, MODEL.stopsMax);
}

/** Share of a ride's long-ride credit that survives at this age in days. */
export function enduranceCredit(ageDays: number): number {
  if (ageDays < 0 || ageDays > MODEL.enduranceFadeDays) return 0;
  if (ageDays <= MODEL.enduranceFullDays) return 1;
  const t = (ageDays - MODEL.enduranceFullDays) / (MODEL.enduranceFadeDays - MODEL.enduranceFullDays);
  return 1 - 0.5 * t;
}

const rideEffortKm = (r: Ride) =>
  effortKm(
    (r.distanceM / 1000) * (r.isVirtual ? MODEL.virtualDistanceFactor : 1),
    r.elevationGainM,
  );
const rideHours = (r: Ride) => r.movingTimeS / 3600;
const ridePower = (r: Ride) =>
  r.hasPowerMeter ? (r.weightedAvgWatts ?? r.avgWatts ?? null) : null;

/**
 * Fraction of FTP a rider can hold (as normalised power) for a given duration.
 * 1.0 at one hour, falling about 10% per doubling, capped for short efforts.
 */
function sustainableFraction(hours: number): number {
  return clamp(1 - 0.1 * Math.log2(hours), 0.7, 1.06);
}

/** Estimate FTP from the best measured-power ride in the lookback. Null without power data. */
export function estimateFtp(rides: Ride[], now: Date): number | null {
  let best = 0;
  for (const r of rides) {
    const p = ridePower(r);
    const h = rideHours(r);
    if (!p || h < 1 / 3 || daysAgo(r.startAt, now) > MODEL.ftpDays) continue;
    best = Math.max(best, p / sustainableFraction(h));
  }
  return best > 0 ? Math.round(best) : null;
}

/** Training stress for one ride. Uses power when measured, otherwise a duration and terrain estimate. */
export function rideStress(r: Ride, ftp: number | null): number {
  const h = rideHours(r);
  const p = ridePower(r);
  let intensity: number;
  if (p && ftp) {
    intensity = clamp(p / ftp, 0.3, 1.3);
  } else {
    const climbRate = h > 0 ? r.elevationGainM / h : 0; // m per hour
    intensity = 0.6 + clamp(climbRate / 5000, 0, 0.2);
  }
  return h * intensity * intensity * 100;
}

export function computeMetrics(rides: Ride[], settings: RiderSettings, now: Date): RiderMetrics {
  const past = rides.filter((r) => r.startAt.getTime() <= now.getTime());
  const estimated = estimateFtp(past, now);
  const ftpWatts = settings.ftpWatts ?? estimated;
  const ftpSource = settings.ftpWatts ? "setting" : estimated ? "estimated" : "none";

  // Daily stress, then exponentially weighted averages for fitness (CTL) and fatigue (ATL).
  const horizon = MODEL.ctlDays * 4;
  const daily = new Array<number>(horizon + 1).fill(0);
  for (const r of past) {
    const d = Math.floor(daysAgo(r.startAt, now));
    if (d >= 0 && d <= horizon) daily[d] += rideStress(r, ftpWatts);
  }
  let ctl = 0;
  let atl = 0;
  for (let d = horizon; d >= 0; d--) {
    ctl += (daily[d] - ctl) / MODEL.ctlDays;
    atl += (daily[d] - atl) / MODEL.atlDays;
  }

  const recent = past.filter((r) => daysAgo(r.startAt, now) <= MODEL.recentDays);
  const window = past.filter((r) => daysAgo(r.startAt, now) <= MODEL.weeklyAvgDays);
  const weeks = MODEL.weeklyAvgDays / 7;
  const sum = (xs: Ride[], f: (r: Ride) => number) => xs.reduce((a, r) => a + f(r), 0);
  const max = (xs: Ride[], f: (r: Ride) => number) => xs.reduce((a, r) => Math.max(a, f(r)), 0);

  return {
    rideCount: past.length,
    ftpWatts,
    ftpSource,
    ctl: round1(ctl),
    atl: round1(atl),
    form: round1(ctl - atl),
    longestRideKm: round1(max(recent, (r) => r.distanceM / 1000)),
    longestRideHours: round1(max(recent, rideHours)),
    longestEffortKm: round1(max(recent, rideEffortKm)),
    enduranceCreditKm: round1(
      max(past, (r) => rideEffortKm(r) * enduranceCredit(daysAgo(r.startAt, now))),
    ),
    biggestClimbDayM: Math.round(max(recent, (r) => r.elevationGainM)),
    weeklyHours: round1(sum(window, rideHours) / weeks),
    weeklyClimbM: Math.round(sum(window, (r) => r.elevationGainM) / weeks),
    weeklyKm: round1(sum(window, (r) => r.distanceM / 1000) / weeks),
  };
}

/**
 * Predict finish time by scaling the rider's own recent long rides to the event's
 * effort distance, then taking a faster-than-median weighted percentile (people
 * ride an event harder than a typical training ride).
 */
export function predictTime(rides: Ride[], demand: RouteDemand, now: Date): Prediction | null {
  const target = demandEffortKm(demand);
  const eligible = (minHours: number) =>
    rides.filter((r) => {
      const age = daysAgo(r.startAt, now);
      return age >= 0 && age <= MODEL.predictionDays && rideHours(r) >= minHours && r.distanceM > 0;
    });
  let pool = eligible(1.5);
  if (pool.length < 3) pool = eligible(0.75);
  if (pool.length === 0) return null;

  const samples = pool
    .map((r) => {
      const e = rideEffortKm(r);
      const similarity = Math.min(e / target, target / e);
      const recency = Math.exp(-daysAgo(r.startAt, now) / 60);
      return {
        hours: rideHours(r) * Math.pow(target / e, MODEL.fatigueExponent),
        weight: similarity * similarity * recency,
        coverage: e / target,
      };
    })
    .sort((a, b) => a.hours - b.hours);

  const total = samples.reduce((a, s) => a + s.weight, 0);
  let acc = 0;
  let movingHours = samples[samples.length - 1].hours;
  for (const s of samples) {
    acc += s.weight;
    if (acc >= total * 0.35) {
      movingHours = s.hours;
      break;
    }
  }

  const bestCoverage = Math.max(...samples.map((s) => s.coverage));
  const confidence =
    pool.length >= 5 && bestCoverage >= 0.5
      ? "high"
      : pool.length >= 3 && bestCoverage >= 0.3
        ? "medium"
        : "low";

  return {
    movingHours: round1(movingHours),
    elapsedHours: round1(movingHours * elapsedFactor(movingHours)),
    confidence,
    basedOnRides: pool.length,
  };
}

export function bandFor(score: number): Band {
  if (score >= 80) return "ready";
  if (score >= 60) return "on-track";
  if (score >= 40) return "work-to-do";
  return "big-stretch";
}

/** Watts needed to keep moving at walking-plus pace (6 km/h) on a gradient. */
export function steepClimbWatts(gradientPct: number, riderKg: number): number {
  const g = gradientPct / 100;
  const mass = riderKg + MODEL.bikeKg;
  const v = 6 / 3.6;
  const gravity = mass * 9.81 * (g / Math.sqrt(1 + g * g)) * v;
  const rolling = mass * 9.81 * 0.005 * v;
  return Math.round((gravity + rolling) / 0.97);
}

export function assess(
  metrics: RiderMetrics,
  demand: RouteDemand,
  prediction: Prediction | null,
  settings: RiderSettings = {},
): Readiness {
  const eventEffortKm = demandEffortKm(demand);
  const elevation = demand.elevationM ?? 0;
  const gaps: Gap[] = [];

  // Endurance: has the rider recently done a ride that is a decent fraction of the event?
  const longTarget = eventEffortKm * MODEL.longRideTarget;
  const endurance = pct(metrics.enduranceCreditKm, longTarget);

  // Climbing: one big day plus consistent weekly volume.
  let climbing = 100;
  if (elevation >= 500) {
    climbing =
      0.6 * pct(metrics.biggestClimbDayM, elevation * MODEL.climbDayTarget) +
      0.4 * pct(metrics.weeklyClimbM, elevation * MODEL.weeklyClimbTarget);
  }

  // Fitness: chronic load against the stress the event will impose.
  const eventHours = prediction?.movingHours ?? eventEffortKm / 27;
  const requiredCtl = round1(
    clamp((eventHours * MODEL.eventTssPerHour) / MODEL.ctlDivisor, 20, 110),
  );
  const fitness = pct(metrics.ctl, requiredCtl);

  const w = MODEL.weights;
  let score = w.endurance * endurance + w.climbing * climbing + w.fitness * fitness;

  if (metrics.rideCount === 0) {
    gaps.push({
      key: "data",
      severity: "critical",
      message: "No rides found yet. Connect Strava or log some rides to get an assessment.",
    });
  }
  if (demand.elevationAssumed) {
    gaps.push({
      key: "data",
      severity: "info",
      message: `No climbing figure is published for this route. We have assumed about ${Math.round(elevation / 50) * 50} m, typical for a sportive of this length, so treat the score and time as rough.`,
    });
  }
  if (endurance < 100 && metrics.rideCount > 0) {
    gaps.push({
      key: "endurance",
      severity: endurance < 50 ? "critical" : "warn",
      message: `Your recent long rides are worth about ${Math.round((metrics.enduranceCreditKm * demand.distanceKm) / eventEffortKm)} km of this route (rides older than 4 weeks count for less). Build to a ride of about ${Math.round(demand.distanceKm * MODEL.longRideTarget)} km on similar terrain.`,
    });
  }
  if (climbing < 100 && metrics.rideCount > 0) {
    gaps.push({
      key: "climbing",
      severity: climbing < 50 ? "critical" : "warn",
      message: `Biggest recent climbing day is ${metrics.biggestClimbDayM} m against ${Math.round(elevation)} m on the day. Aim for a ${Math.round((elevation * MODEL.climbDayTarget) / 50) * 50} m day and about ${Math.round((elevation * MODEL.weeklyClimbTarget) / 50) * 50} m a week.`,
    });
  }
  if (fitness < 100 && metrics.rideCount > 0) {
    gaps.push({
      key: "fitness",
      severity: fitness < 50 ? "critical" : "warn",
      message: `Training load (CTL) is ${Math.round(metrics.ctl)}; this route suits about ${Math.round(requiredCtl)}. Consistent weekly volume closes this, at roughly ${MODEL.weeklyCtlGain} points a week.`,
    });
  }

  if (demand.cutoffHours && prediction) {
    const margin = demand.cutoffHours - prediction.elapsedHours;
    if (margin < 0) {
      score = Math.min(score, 55);
      gaps.push({
        key: "cutoff",
        severity: "critical",
        message: `Predicted ${formatHours(prediction.elapsedHours)} is outside the ${formatHours(demand.cutoffHours)} time limit.`,
      });
    } else if (margin < demand.cutoffHours * 0.1) {
      gaps.push({
        key: "cutoff",
        severity: "warn",
        message: `Predicted ${formatHours(prediction.elapsedHours)} leaves only ${formatHours(margin)} inside the time limit.`,
      });
    }
  }

  const grad = demand.maxGradientPct ?? 0;
  if (grad >= 15) {
    const ftp = metrics.ftpWatts;
    const kg = settings.weightKg;
    if (ftp && kg) {
      const need = steepClimbWatts(grad, kg);
      const ratio = need / ftp;
      gaps.push({
        key: "steep",
        severity: ratio > 1.3 ? "warn" : "info",
        message: `Ramps of ${grad}% need about ${need} W just to keep moving at 6 km/h, which is ${Math.round(ratio * 100)}% of your FTP. ${ratio > 1.3 ? "Fit your lowest gears and expect to be deep in the red, or walking." : "Manageable with low gearing."}`,
      });
    } else {
      gaps.push({
        key: "steep",
        severity: "info",
        message: `Includes ramps of around ${grad}%. Add your weight and FTP in settings to see what that demands of you.`,
      });
    }
  }

  score = Math.round(clamp(score, 0, 100));
  return {
    score,
    band: bandFor(score),
    components: {
      endurance: Math.round(endurance),
      climbing: Math.round(climbing),
      fitness: Math.round(fitness),
    },
    prediction,
    requiredCtl,
    eventEffortKm: round1(eventEffortKm),
    gaps,
  };
}

/** Where sensible training could take these metrics in the weeks available. */
export function projectMetrics(metrics: RiderMetrics, weeksToEvent: number): RiderMetrics {
  const weeks = Math.max(0, Math.floor(weeksToEvent) - MODEL.taperWeeks);
  const growth = Math.min(
    Math.pow(1 + MODEL.weeklyLongRideGrowth, weeks),
    MODEL.maxLongRideGrowth,
  );
  return {
    ...metrics,
    ctl: round1(metrics.ctl + Math.min(MODEL.weeklyCtlGain * weeks, MODEL.maxCtlGain)),
    longestEffortKm: round1(Math.max(metrics.longestEffortKm, 40) * growth),
    enduranceCreditKm: round1(Math.max(metrics.enduranceCreditKm, 40) * growth),
    longestRideKm: round1(Math.max(metrics.longestRideKm, 30) * growth),
    biggestClimbDayM: Math.round(Math.max(metrics.biggestClimbDayM, 300) * growth),
    weeklyClimbM: Math.round(Math.max(metrics.weeklyClimbM, 300) * growth),
  };
}

export interface Assessment {
  now: Readiness;
  /** Score achievable by event day with steady training. Null when the date is unknown or past. */
  projectedScore: number | null;
  challenge: Challenge;
  weeksToEvent: number | null;
}

export function assessRoute(
  rides: Ride[],
  metrics: RiderMetrics,
  settings: RiderSettings,
  rawDemand: RouteDemand,
  eventDate: Date | null,
  now: Date,
): Assessment {
  const demand: RouteDemand =
    rawDemand.elevationM == null
      ? {
          ...rawDemand,
          elevationM: Math.round(rawDemand.distanceKm * MODEL.assumedClimbPerKm),
          elevationAssumed: true,
        }
      : rawDemand;
  const prediction = predictTime(rides, demand, now);
  const current = assess(metrics, demand, prediction, settings);
  let weeksToEvent: number | null = null;
  let projectedScore: number | null = null;
  if (eventDate) {
    const w = (eventDate.getTime() - now.getTime()) / (7 * DAY_MS);
    if (w >= 0) {
      weeksToEvent = Math.floor(w);
      projectedScore = Math.max(
        current.score,
        assess(projectMetrics(metrics, w), demand, prediction, settings).score,
      );
    }
  }
  const reachable = projectedScore ?? current.score;
  let challenge: Challenge =
    current.score >= 75
      ? "comfortable"
      : reachable >= 75
        ? "stretch"
        : reachable >= 55
          ? "epic"
          : "beyond";
  if (
    challenge !== "beyond" &&
    prediction &&
    prediction.elapsedHours > MODEL.epicElapsedHours
  ) {
    challenge = "epic";
  }
  return { now: current, projectedScore, challenge, weeksToEvent };
}

export function formatHours(h: number): string {
  const totalMin = Math.round(h * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${hh}h ${String(mm).padStart(2, "0")}m`;
}

/** Great-circle distance in km. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}
