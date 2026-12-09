import {
  MODEL,
  MODEL_VERSION,
  assessRoute,
  computeMetrics,
  type Ride,
  type RiderSettings,
  type RouteDemand,
} from "../readiness/engine";
import type { ReadinessSnapshot } from "../db/schema";

export type Grade = "A+" | "A" | "B" | "C" | "D" | "E";

export const GRADES: Record<Grade, string> = {
  "A+": "Well ahead of prediction",
  A: "Ahead of prediction",
  B: "On prediction",
  C: "A little behind prediction",
  D: "Behind prediction",
  E: "Well behind prediction",
};

/** The eve of an event: the snapshot uses only rides finished before this. */
const EVE_HOURS = 12;

/**
 * Grade a ride against the rider's own prediction. Not a ranking against other riders:
 * Strava's terms do not allow showing one athlete's data to another.
 */
export function gradeRide(actualMovingH: number, predictedMovingH: number): Grade {
  const r = actualMovingH / predictedMovingH;
  if (r <= 0.92) return "A+";
  if (r <= 0.98) return "A";
  if (r <= 1.04) return "B";
  if (r <= 1.12) return "C";
  if (r <= 1.25) return "D";
  return "E";
}

/** Predicted time rescaled to the distance actually ridden (a few km either way). */
export function predictionForDistance(predictedH: number, routeKm: number, riddenKm: number): number {
  return predictedH * Math.pow(riddenKm / routeKm, MODEL.fatigueExponent);
}

export function buildSnapshot(
  rides: Ride[],
  eventRide: Ride,
  settings: RiderSettings,
  routeDemand: RouteDemand,
): { snapshot: ReadinessSnapshot; grade: Grade | null } {
  // Looking back, we know how much the day climbed: use it when the catalogue has no
  // figure, rather than a generic assumption that would skew the grade.
  const demand: RouteDemand =
    routeDemand.elevationM == null ? { ...routeDemand, elevationM: eventRide.elevationGainM } : routeDemand;
  const eve = new Date(eventRide.startAt.getTime() - EVE_HOURS * 3_600_000);
  const metrics = computeMetrics(rides, settings, eve);
  const a = assessRoute(rides, metrics, settings, demand, eventRide.startAt, eve);
  const p = a.now.prediction;
  const snapshot: ReadinessSnapshot = {
    modelVersion: MODEL_VERSION,
    takenAt: eve.toISOString(),
    ftpWatts: metrics.ftpWatts,
    score: a.now.score,
    band: a.now.band,
    components: a.now.components,
    gaps: a.now.gaps.map((g) => g.message),
    ctl: metrics.ctl,
    atl: metrics.atl,
    form: metrics.form,
    enduranceCreditKm: metrics.enduranceCreditKm,
    weeklyHours: metrics.weeklyHours,
    weeklyClimbM: metrics.weeklyClimbM,
    predictedMovingH: p?.movingHours ?? null,
    predictedElapsedH: p?.elapsedHours ?? null,
    predictionConfidence: p?.confidence ?? null,
  };
  const grade = p
    ? gradeRide(
        eventRide.movingTimeS / 3600,
        predictionForDistance(p.movingHours, demand.distanceKm, eventRide.distanceM / 1000),
      )
    : null;
  return { snapshot, grade };
}
