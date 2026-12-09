import { MODEL, effortKm, type RiderMetrics, type RouteDemand } from "../readiness/engine";

export type Phase = "base" | "build" | "peak" | "taper" | "event";
export type SessionKind = "long" | "intervals" | "climbing" | "endurance" | "recovery" | "event";

export interface Session {
  day: "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
  kind: SessionKind;
  title: string;
  detail: string;
  hours: number;
  distanceKm?: number;
  climbM?: number;
}

export interface PlanWeek {
  index: number;
  startDate: Date;
  weeksOut: number;
  phase: Phase;
  isRecovery: boolean;
  targetHours: number;
  sessions: Session[];
}

export interface Plan {
  weeks: PlanWeek[];
  /** Long ride the plan peaks at, as a fraction of event effort. */
  peakCoverage: number;
  warnings: string[];
  /** Set when the event is further out than the plan length. */
  startsOn: Date | null;
}

const MAX_WEEKS = 20;
const WEEK_MS = 7 * 86_400_000;
const round = (x: number, step: number) => Math.round(x / step) * step;
const half = (x: number) => Math.round(x * 2) / 2;

function watts(ftp: number | null, lo: number, hi: number): string {
  if (!ftp) return `${Math.round(lo * 100)} to ${Math.round(hi * 100)}% of FTP`;
  return `${Math.round(ftp * lo)} to ${Math.round(ftp * hi)} W`;
}

function intervalSession(phase: Phase, ftp: number | null, easy: boolean): Session {
  if (phase === "base") {
    return {
      day: "Tue",
      kind: "intervals",
      title: easy ? "Tempo 2 x 12 min" : "Tempo 2 x 20 min",
      detail: `Steady tempo at ${watts(ftp, 0.76, 0.9)}, 5 min easy between. Builds the aerobic base.`,
      hours: easy ? 1 : 1.25,
    };
  }
  if (phase === "build") {
    return {
      day: "Tue",
      kind: "intervals",
      title: easy ? "Sweet spot 2 x 15 min" : "Sweet spot 3 x 15 min",
      detail: `Just under threshold at ${watts(ftp, 0.88, 0.94)}, 5 min easy between. The most time-efficient way to raise sustainable power.`,
      hours: easy ? 1 : 1.25,
    };
  }
  if (phase === "peak") {
    return {
      day: "Tue",
      kind: "intervals",
      title: easy ? "Threshold 3 x 8 min" : "Threshold 4 x 8 min",
      detail: `Hard but controlled at ${watts(ftp, 0.95, 1.05)}, 4 min easy between.`,
      hours: 1.25,
    };
  }
  return {
    day: "Tue",
    kind: "intervals",
    title: "Openers 3 x 5 min",
    detail: `Short efforts at ${watts(ftp, 0.9, 1.0)} to stay sharp without adding fatigue.`,
    hours: 0.75,
  };
}

export function buildPlan(
  metrics: RiderMetrics,
  demand: RouteDemand,
  eventDate: Date,
  now: Date,
): Plan {
  const warnings: string[] = [];
  const totalWeeks = Math.floor((eventDate.getTime() - now.getTime()) / WEEK_MS) + 1;
  if (totalWeeks < 1) return { weeks: [], peakCoverage: 0, warnings: ["This event has passed."], startsOn: null };

  const n = Math.min(totalWeeks, MAX_WEEKS);
  const planStart = new Date(eventDate.getTime() - n * WEEK_MS + 86_400_000);
  const startsOn = totalWeeks > MAX_WEEKS ? planStart : null;

  const eventEffort = effortKm(demand.distanceKm, demand.elevationM);
  const climbPerKm = demand.elevationM ? demand.elevationM / demand.distanceKm : 8;
  const hilly = (demand.elevationM ?? 0) >= 1500;
  // Rider's long-ride pace in effort km per hour, from their own longest recent ride.
  const pace =
    metrics.longestRideHours > 0.5 ? metrics.longestEffortKm / metrics.longestRideHours : 24;

  const longCap = eventEffort * 0.8;
  let longEffort = Math.min(Math.max(metrics.longestEffortKm * 0.9, 40), longCap);
  let weeklyHours = Math.max(metrics.weeklyHours, 3);
  const hoursCap = Math.max(12, (eventEffort / pace) * 1.4);
  let peakLong = 0;

  const trainingWeeks = Math.max(0, n - MODEL.taperWeeks);
  const weeks: PlanWeek[] = [];

  for (let i = 0; i < n; i++) {
    const weeksOut = n - i;
    let phase: Phase;
    if (weeksOut === 1) phase = "event";
    else if (weeksOut === 2) phase = "taper";
    else {
      const p = trainingWeeks > 0 ? i / trainingWeeks : 1;
      phase = p < 0.4 ? "base" : p < 0.8 ? "build" : "peak";
    }
    const training = phase === "base" || phase === "build" || phase === "peak";
    // Every fourth training week backs off, unless it is the last one before taper.
    const isRecovery = training && (i + 1) % 4 === 0 && weeksOut > 3;

    const sessions: Session[] = [];
    let weekLong = longEffort;
    let weekHours = weeklyHours;
    if (isRecovery) {
      weekLong *= 0.7;
      weekHours *= 0.7;
    } else if (phase === "taper") {
      weekLong = Math.max(peakLong, longEffort) * 0.5;
      weekHours *= 0.6;
    } else if (phase === "event") {
      weekHours *= 0.3;
    }

    if (phase === "event") {
      sessions.push(intervalSession("event", metrics.ftpWatts, true));
      sessions.push({
        day: "Thu",
        kind: "recovery",
        title: "Easy spin",
        detail: "45 minutes very easy with a couple of 30 second leg openers. Check the bike over.",
        hours: 0.75,
      });
      sessions.push({
        day: "Sun",
        kind: "event",
        title: "Event day",
        detail: `${Math.round(demand.distanceKm)} km${demand.elevationM ? ` with ${Math.round(demand.elevationM)} m of climbing` : ""}. Start steady, eat early and often.`,
        hours: half(eventEffort / pace),
        distanceKm: demand.distanceKm,
        climbM: demand.elevationM ?? undefined,
      });
    } else {
      const longKm = round(weekLong / (1 + (climbPerKm / 100) * MODEL.climbKmPer100m), 5);
      const longClimb = round(longKm * climbPerKm, 50);
      const longHours = half(weekLong / pace);
      sessions.push(intervalSession(phase, metrics.ftpWatts, isRecovery));
      if (hilly && phase !== "taper") {
        const reps = isRecovery ? 3 : phase === "base" ? 4 : phase === "build" ? 5 : 6;
        sessions.push({
          day: "Thu",
          kind: "climbing",
          title: `Hill repeats ${reps} x 5 min`,
          detail: `Find a steady climb. Ride each rep seated at ${watts(metrics.ftpWatts, 0.95, 1.05)}, roll back down to recover. Indoors, use a climb simulation.`,
          hours: 1.25,
        });
      } else {
        sessions.push({
          day: "Thu",
          kind: "endurance",
          title: "Endurance ride",
          detail: `Conversational pace at ${watts(metrics.ftpWatts, 0.6, 0.75)}.`,
          hours: phase === "taper" ? 0.75 : 1,
        });
      }
      sessions.push({
        day: "Sat",
        kind: "long",
        title: `Long ride ${longKm} km`,
        detail: `About ${longClimb} m of climbing at event pace or easier. Practise fuelling: 60 to 90 g of carbohydrate an hour.`,
        hours: longHours,
        distanceKm: longKm,
        climbM: longClimb,
      });
      const used = sessions.reduce((a, s) => a + s.hours, 0);
      const spare = weekHours - used;
      if (spare >= 0.75) {
        sessions.push({
          day: "Sun",
          kind: "recovery",
          title: "Easy ride",
          detail: "Flat and genuinely easy. Skip it if you are tired.",
          hours: Math.min(half(spare), 2.5),
        });
      }
    }

    weeks.push({
      index: i,
      startDate: new Date(planStart.getTime() + i * WEEK_MS),
      weeksOut,
      phase,
      isRecovery,
      targetHours: half(sessions.reduce((a, s) => a + s.hours, 0)),
      sessions,
    });

    if (training && !isRecovery) {
      peakLong = Math.max(peakLong, longEffort);
      longEffort = Math.min(longEffort * (1 + MODEL.weeklyLongRideGrowth), longCap);
      weeklyHours = Math.min(weeklyHours * 1.07, hoursCap);
    }
  }

  const peakCoverage = eventEffort > 0 ? peakLong / eventEffort : 0;
  if (trainingWeeks === 0) {
    warnings.push("There is no time left to build fitness. This plan only keeps you fresh for the day.");
  } else if (peakCoverage < MODEL.longRideTarget) {
    warnings.push(
      `With ${n} weeks available the long ride peaks at ${Math.round(peakCoverage * 100)}% of the event's effort, short of the ${Math.round(MODEL.longRideTarget * 100)}% that makes for a comfortable day. Consider a shorter route option or a later event.`,
    );
  }
  return { weeks, peakCoverage, warnings, startsOn };
}
