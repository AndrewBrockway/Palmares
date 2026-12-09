/**
 * What kind of rider someone is, worked out from a year of rides with fixed rules.
 * Each trait is scored 0 to 100 against plain thresholds, so a rider can always see
 * why they got the label they did.
 */
export interface ProfileRide {
  startAt: Date;
  movingTimeS: number;
  distanceM: number;
  elevationGainM: number;
  sportType: string;
  isVirtual: boolean;
  isCommute?: boolean;
  name?: string;
  maxWatts?: number | null;
}

export type TraitKey =
  | "climber"
  | "rouleur"
  | "sprinter"
  | "zwifter"
  | "commuter"
  | "randonneur"
  | "gravel"
  | "weekender";

export interface Trait {
  key: TraitKey;
  label: string;
  score: number;
  evidence: string;
  /** False when we lack the data to judge, for example sprinting without a power meter. */
  measured: boolean;
}

export interface RiderType {
  primary: { key: TraitKey | "all-rounder" | "newcomer"; label: string; blurb: string };
  secondary: { key: TraitKey; label: string } | null;
  traits: Trait[];
  rideCount: number;
}

export const TYPE_RULES = {
  minRides: 8,
  /** A trait must reach this score to name the rider. */
  namingScore: 45,
  climbPerKm: [8, 20], // m climbed per outdoor km: none to full marks
  longRideKm: 80,
  longShare: [0.1, 0.55], // share of outdoor distance done in long rides
  sprintRatio: [2.5, 5], // peak watts over FTP
  virtualShare: [0.1, 0.6], // share of hours indoors
  commuteShare: [0.05, 0.4], // share of rides
  commuteMaxKm: 30,
  centuryKm: 160,
  centuries: [0, 6],
  offRoadShare: [0.05, 0.5], // share of hours on gravel or MTB
  weekendShare: [0.5, 0.9], // share of hours on Saturday and Sunday
} as const;

const TYPES: Record<TraitKey, { label: string; blurb: string }> = {
  climber: { label: "Grimpeur", blurb: "You go looking for hills. Your riding packs far more climbing into each kilometre than most." },
  rouleur: { label: "Rouleur", blurb: "A diesel engine. Most of your distance comes from long, steady days out." },
  sprinter: { label: "Sprinter", blurb: "A big kick. Your peak power is high for your threshold." },
  zwifter: { label: "Zwifter", blurb: "The pain cave is home. A large share of your hours are ridden indoors." },
  commuter: { label: "Commuter", blurb: "The bike is how you get about. Short weekday rides make up much of your riding." },
  randonneur: { label: "Randonneur", blurb: "Distance is the point. You ride hundred-mile days more often than most ride fifty." },
  gravel: { label: "Gravelleur", blurb: "Tarmac optional. Much of your time is spent off road." },
  weekender: { label: "Weekend warrior", blurb: "Weekdays are for work. Nearly all your riding happens on Saturday and Sunday." },
};

const scale = (v: number, [lo, hi]: readonly [number, number]) =>
  Math.round(Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 100);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const hours = (r: ProfileRide) => r.movingTimeS / 3600;
const km = (r: ProfileRide) => r.distanceM / 1000;
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

/** A flagged commute, or one of two or more short outdoor rides on the same weekday. */
function commutes(rides: ProfileRide[]): Set<ProfileRide> {
  const out = new Set<ProfileRide>();
  const byDay = new Map<string, ProfileRide[]>();
  for (const r of rides) {
    if (r.isVirtual) continue;
    if (r.isCommute || /commut/i.test(r.name ?? "")) out.add(r);
    const dow = r.startAt.getUTCDay();
    if (dow === 0 || dow === 6 || km(r) > TYPE_RULES.commuteMaxKm) continue;
    const key = r.startAt.toISOString().slice(0, 10);
    byDay.set(key, [...(byDay.get(key) ?? []), r]);
  }
  for (const list of byDay.values()) if (list.length >= 2) list.forEach((r) => out.add(r));
  return out;
}

export function classifyRider(all: ProfileRide[], ftpWatts: number | null, now: Date, days = 365): RiderType {
  const from = now.getTime() - days * 86_400_000;
  const rides = all.filter((r) => r.startAt.getTime() > from && r.startAt.getTime() <= now.getTime());
  return classifyRides(rides, ftpWatts);
}

export function classifyRides(rides: ProfileRide[], ftpWatts: number | null): RiderType {
  const R = TYPE_RULES;
  const outdoor = rides.filter((r) => !r.isVirtual);
  const totalH = sum(rides, hours) || 1;
  const outKm = sum(outdoor, km);

  const climbPerKm = outKm > 0 ? sum(outdoor, (r) => r.elevationGainM) / outKm : 0;
  const longShare = outKm > 0 ? sum(outdoor.filter((r) => km(r) >= R.longRideKm), km) / outKm : 0;
  const virtualShare = sum(rides.filter((r) => r.isVirtual), hours) / totalH;
  const commuteCount = commutes(rides).size;
  const commuteShare = rides.length ? commuteCount / rides.length : 0;
  const centuries = rides.filter((r) => km(r) >= R.centuryKm).length;
  const offRoad = sum(rides.filter((r) => r.sportType === "GravelRide" || r.sportType === "MountainBikeRide"), hours) / totalH;
  const weekend = sum(rides.filter((r) => [0, 6].includes(r.startAt.getUTCDay())), hours) / totalH;

  const peaks = rides.map((r) => r.maxWatts ?? 0).filter((w) => w > 0).sort((a, b) => a - b);
  const peak = peaks.length >= 5 ? peaks[Math.floor(peaks.length * 0.9)] : null;
  const sprintRatio = peak && ftpWatts ? peak / ftpWatts : null;

  const t = (key: TraitKey, score: number, evidence: string, measured = true): Trait => ({
    key, label: TYPES[key].label, score, evidence, measured,
  });
  const traits = [
    t("climber", scale(climbPerKm, R.climbPerKm), `${climbPerKm.toFixed(1)} m climbed per km outdoors`),
    t("rouleur", scale(longShare, R.longShare), `${pct(longShare)} of outdoor distance in rides over ${R.longRideKm} km`),
    sprintRatio
      ? t("sprinter", scale(sprintRatio, R.sprintRatio), `Peak power ${Math.round(peak!)} W, ${sprintRatio.toFixed(1)} times your threshold`)
      : t("sprinter", 0, "Needs a power meter and a threshold power to judge", false),
    t("zwifter", scale(virtualShare, R.virtualShare), `${pct(virtualShare)} of hours ridden indoors`),
    t("commuter", scale(commuteShare, R.commuteShare), `${commuteCount} commutes, ${pct(commuteShare)} of rides`),
    t("randonneur", scale(centuries, R.centuries), `${centuries} ride${centuries === 1 ? "" : "s"} of ${R.centuryKm} km or more`),
    t("gravel", scale(offRoad, R.offRoadShare), `${pct(offRoad)} of hours on gravel or mountain bike`),
    t("weekender", scale(weekend, R.weekendShare), `${pct(weekend)} of hours at the weekend`),
  ];

  if (rides.length < R.minRides) {
    return {
      primary: { key: "newcomer", label: "Still finding out", blurb: `We need at least ${R.minRides} rides in the period to say what kind of rider you are.` },
      secondary: null,
      traits,
      rideCount: rides.length,
    };
  }
  const ranked = [...traits].sort((a, b) => b.score - a.score);
  const [first, second] = ranked;
  const primary =
    first.score >= R.namingScore
      ? { key: first.key, ...TYPES[first.key] }
      : { key: "all-rounder" as const, label: "All-rounder", blurb: "No single habit dominates. You mix terrain, distance and indoor riding without a clear speciality." };
  const secondary =
    first.score >= R.namingScore && second.score >= R.namingScore ? { key: second.key, label: second.label } : null;
  return { primary, secondary, traits, rideCount: rides.length };
}
