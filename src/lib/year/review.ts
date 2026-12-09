import { rideStress, MODEL, type Ride } from "../readiness/engine";
import { classifyRides, type ProfileRide, type RiderType } from "../profile/rider-type";

export interface YearRide extends Ride, ProfileRide {
  id: string;
  name: string;
  isVirtual: boolean;
}

export interface Totals {
  rides: number;
  km: number;
  hours: number;
  climbM: number;
  activeDays: number;
}

export interface BigDay {
  id: string;
  name: string;
  date: Date;
  km: number;
  hours: number;
  climbM: number;
  isVirtual: boolean;
}

export interface YearReview {
  year: number;
  inProgress: boolean;
  totals: Totals;
  /** The year before, cut at the same day of the year when this year is unfinished. */
  previous: Totals | null;
  indoor: Totals;
  longestStreak: number;
  /** Twelve months, January first. */
  months: { km: number; hours: number; climbM: number }[];
  /** Kilometres by day, keyed YYYY-MM-DD. */
  days: Record<string, number>;
  /** Hours by weekday, Monday first. */
  weekdays: number[];
  longest: BigDay | null;
  hilliest: BigDay | null;
  longestTime: BigDay | null;
  rides100km: number;
  rides100mi: number;
  everests: number;
  /** Fitness (CTL) at the end of each week of the year. */
  fitness: { date: Date; ctl: number }[];
  peakFitness: { date: Date; ctl: number } | null;
  bestMonth: number | null;
  riderType: RiderType;
  headlines: string[];
}

const DAY = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function totals(rides: YearRide[]): Totals {
  return {
    rides: rides.length,
    km: rides.reduce((a, r) => a + r.distanceM / 1000, 0),
    hours: rides.reduce((a, r) => a + r.movingTimeS / 3600, 0),
    climbM: rides.reduce((a, r) => a + r.elevationGainM, 0),
    activeDays: new Set(rides.map((r) => dayKey(r.startAt))).size,
  };
}

const bigDay = (r: YearRide | undefined): BigDay | null =>
  r
    ? { id: r.id, name: r.name, date: r.startAt, km: r.distanceM / 1000, hours: r.movingTimeS / 3600, climbM: r.elevationGainM, isVirtual: r.isVirtual }
    : null;

const maxBy = <T,>(xs: T[], f: (x: T) => number) => xs.reduce<T | undefined>((b, x) => (b === undefined || f(x) > f(b) ? x : b), undefined);

/** Weekly fitness through the year, seeded from the rides before it. */
function fitnessCurve(all: YearRide[], year: number, ftp: number | null, end: Date) {
  const start = Date.UTC(year, 0, 1);
  const seedFrom = start - MODEL.ctlDays * 4 * DAY;
  const stress = new Map<string, number>();
  for (const r of all) {
    const t = r.startAt.getTime();
    if (t < seedFrom || t > end.getTime()) continue;
    const k = dayKey(r.startAt);
    stress.set(k, (stress.get(k) ?? 0) + rideStress(r, ftp));
  }
  const out: { date: Date; ctl: number }[] = [];
  let ctl = 0;
  for (let t = seedFrom; t <= end.getTime(); t += DAY) {
    const d = new Date(t);
    ctl += ((stress.get(dayKey(d)) ?? 0) - ctl) / MODEL.ctlDays;
    if (t >= start && d.getUTCDay() === 0) out.push({ date: d, ctl: Math.round(ctl * 10) / 10 });
  }
  return out;
}

export function yearsWithRides(all: { startAt: Date }[]): number[] {
  return [...new Set(all.map((r) => r.startAt.getUTCFullYear()))].sort((a, b) => b - a);
}

export function buildYear(all: YearRide[], year: number, ftp: number | null, now: Date): YearReview {
  const inProgress = now.getUTCFullYear() === year;
  const end = inProgress ? now : new Date(Date.UTC(year + 1, 0, 1) - 1);
  const rides = all.filter((r) => r.startAt.getUTCFullYear() === year && r.startAt.getTime() <= end.getTime());
  const prevEnd = new Date(end);
  prevEnd.setUTCFullYear(year - 1);
  const prevRides = all.filter((r) => r.startAt.getUTCFullYear() === year - 1 && r.startAt.getTime() <= prevEnd.getTime());

  const months = Array.from({ length: 12 }, () => ({ km: 0, hours: 0, climbM: 0 }));
  const days: Record<string, number> = {};
  const weekdays = new Array<number>(7).fill(0);
  for (const r of rides) {
    const m = months[r.startAt.getUTCMonth()];
    m.km += r.distanceM / 1000;
    m.hours += r.movingTimeS / 3600;
    m.climbM += r.elevationGainM;
    const k = dayKey(r.startAt);
    days[k] = (days[k] ?? 0) + r.distanceM / 1000;
    weekdays[(r.startAt.getUTCDay() + 6) % 7] += r.movingTimeS / 3600;
  }

  let longestStreak = 0;
  let run = 0;
  for (let t = Date.UTC(year, 0, 1); t <= end.getTime(); t += DAY) {
    run = days[dayKey(new Date(t))] != null ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
  }

  const t = totals(rides);
  const fitness = fitnessCurve(all, year, ftp, end);
  const peakFitness = maxBy(fitness, (f) => f.ctl) ?? null;
  const bestMonthIdx = months.reduce((b, m, i) => (m.km > months[b].km ? i : b), 0);
  const bestMonth = t.km > 0 ? bestMonthIdx : null;
  const longest = bigDay(maxBy(rides, (r) => r.distanceM));
  const hilliest = bigDay(maxBy(rides, (r) => r.elevationGainM));
  const previous = prevRides.length ? totals(prevRides) : null;
  const indoor = totals(rides.filter((r) => r.isVirtual));
  const everests = t.climbM / 8849;

  const headlines: string[] = [];
  const n = (v: number) => Math.round(v).toLocaleString("en-GB");
  if (previous && previous.km > 0) {
    const change = (t.km - previous.km) / previous.km;
    const versus = inProgress ? "than at this point last year" : `than in ${year - 1}`;
    if (Math.abs(change) >= 0.03) headlines.push(`You rode ${Math.round(Math.abs(change) * 100)}% ${change > 0 ? "further" : "less far"} ${versus}.`);
    else headlines.push(`Almost exactly the same distance ${inProgress ? "as at this point last year" : `as ${year - 1}`}.`);
  }
  if (bestMonth != null) headlines.push(`${MONTHS[bestMonth]} was your biggest month at ${n(months[bestMonth].km)} km.`);
  if (peakFitness && peakFitness.ctl > 0) {
    headlines.push(`You were at your fittest in the week of ${peakFitness.date.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}.`);
  }
  if (everests >= 1) headlines.push(`You climbed the height of Everest ${everests.toFixed(1)} times.`);
  if (t.hours > 0 && indoor.hours / t.hours >= 0.25) headlines.push(`${Math.round((indoor.hours / t.hours) * 100)}% of your hours were indoors.`);
  if (longestStreak >= 4) headlines.push(`Your longest run of riding days was ${longestStreak}.`);

  return {
    year,
    inProgress,
    totals: t,
    previous,
    indoor,
    longestStreak,
    months,
    days,
    weekdays,
    longest,
    hilliest,
    longestTime: bigDay(maxBy(rides, (r) => r.movingTimeS)),
    rides100km: rides.filter((r) => r.distanceM >= 100_000).length,
    rides100mi: rides.filter((r) => r.distanceM >= 160_934).length,
    everests,
    fitness,
    peakFitness,
    bestMonth,
    riderType: classifyRides(rides, ftp),
    headlines,
  };
}
