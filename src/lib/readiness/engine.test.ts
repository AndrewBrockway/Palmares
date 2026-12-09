import { describe, expect, it } from "vitest";
import {
  assess,
  elapsedFactor,
  enduranceCredit,
  assessRoute,
  computeMetrics,
  effortKm,
  estimateFtp,
  haversineKm,
  predictTime,
  rideStress,
  steepClimbWatts,
  type Ride,
  type RouteDemand,
} from "./engine";
import { demoRides, DEMO_RIDER } from "../demo";
import { buildPlan } from "../plan/generator";

const NOW = new Date("2027-01-10T12:00:00Z");
const day = 86_400_000;
const ride = (daysBack: number, hours: number, km: number, climb: number, np?: number): Ride => ({
  startAt: new Date(NOW.getTime() - daysBack * day),
  movingTimeS: hours * 3600,
  distanceM: km * 1000,
  elevationGainM: climb,
  weightedAvgWatts: np ?? null,
  hasPowerMeter: np != null,
});

const FRED: RouteDemand = { distanceKm: 180, elevationM: 3900, cutoffHours: null, maxGradientPct: 30 };
const EASY: RouteDemand = { distanceKm: 60, elevationM: 500, cutoffHours: null };

describe("building blocks", () => {
  it("converts climbing into effort km", () => {
    expect(effortKm(100, 2000)).toBe(130);
    expect(effortKm(100, null)).toBe(100);
  });

  it("estimates FTP from a one hour measured effort and ignores estimated power", () => {
    expect(estimateFtp([ride(5, 1, 30, 100, 250)], NOW)).toBe(250);
    expect(estimateFtp([{ ...ride(5, 1, 30, 100, 250), hasPowerMeter: false }], NOW)).toBeNull();
    // A two hour ride at 225 W implies a higher one hour number.
    expect(estimateFtp([ride(5, 2, 60, 100, 225)], NOW)).toBe(250);
  });

  it("scores an hour at FTP as 100 stress and falls back without power", () => {
    expect(rideStress(ride(1, 1, 30, 0, 250), 250)).toBeCloseTo(100);
    const flat = rideStress(ride(1, 2, 50, 0), null);
    const hilly = rideStress(ride(1, 2, 50, 1500), null);
    expect(flat).toBeCloseTo(72);
    expect(hilly).toBeGreaterThan(flat);
  });

  it("needs roughly 400 W to crawl up a 30% ramp at 78 kg", () => {
    const w = steepClimbWatts(30, 78);
    expect(w).toBeGreaterThan(380);
    expect(w).toBeLessThan(440);
  });

  it("measures London to Paris at about 344 km", () => {
    expect(haversineKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeCloseTo(344, -1);
  });
});

describe("prediction", () => {
  it("returns null with no rides", () => {
    expect(predictTime([], FRED, NOW)).toBeNull();
  });

  it("predicts a like-for-like ride at about the same time", () => {
    const rides = [1, 8, 15, 22, 29].map((d) => ride(d, 4, 100, 1000));
    const p = predictTime(rides, { distanceKm: 100, elevationM: 1000, cutoffHours: null }, NOW)!;
    expect(p.movingHours).toBeCloseTo(4, 1);
    expect(p.confidence).toBe("high");
  });

  it("scales up more than linearly for a longer event", () => {
    const rides = [1, 8, 15, 22, 29].map((d) => ride(d, 4, 100, 1000));
    const p = predictTime(rides, { distanceKm: 200, elevationM: 2000, cutoffHours: null }, NOW)!;
    expect(p.movingHours).toBeGreaterThan(8);
    expect(p.movingHours).toBeLessThan(9);
  });
});

describe("assessment", () => {
  it("gives an untrained rider a low score and a data gap", () => {
    const m = computeMetrics([], {}, NOW);
    const r = assess(m, FRED, null);
    expect(r.score).toBe(0);
    expect(r.gaps.some((g) => g.key === "data")).toBe(true);
  });

  it("rates the demo rider ready for an easy route and far from the Fred Whitton", () => {
    const rides = demoRides(NOW);
    const m = computeMetrics(rides, DEMO_RIDER, NOW);
    expect(m.ftpSource).toBe("estimated");
    expect(m.ftpWatts).toBeGreaterThan(215);
    expect(m.ftpWatts).toBeLessThan(255);
    expect(m.ctl).toBeGreaterThan(35);
    expect(m.ctl).toBeLessThan(75);

    const easy = assessRoute(rides, m, DEMO_RIDER, EASY, null, NOW);
    expect(easy.now.band).toBe("ready");
    expect(easy.challenge).toBe("comfortable");

    const fred = assessRoute(rides, m, DEMO_RIDER, FRED, new Date("2027-05-09"), NOW);
    expect(fred.now.score).toBeLessThan(easy.now.score);
    expect(fred.now.score).toBeLessThan(75);
    expect(fred.projectedScore!).toBeGreaterThan(fred.now.score);
    expect(fred.now.prediction!.movingHours).toBeGreaterThan(7.5);
    expect(fred.now.prediction!.movingHours).toBeLessThan(11);
    expect(fred.now.gaps.some((g) => g.key === "steep")).toBe(true);
  });

  it("caps the score when the prediction misses the cutoff", () => {
    const rides = Array.from({ length: 30 }, (_, i) => ride(i * 3 + 1, 5, 100, 1500, 200));
    const m = computeMetrics(rides, {}, NOW);
    const demand: RouteDemand = { distanceKm: 100, elevationM: 1500, cutoffHours: 4 };
    const r = assess(m, demand, predictTime(rides, demand, NOW));
    expect(r.score).toBeLessThanOrEqual(55);
    expect(r.gaps.some((g) => g.key === "cutoff" && g.severity === "critical")).toBe(true);
  });
});

describe("virtual rides", () => {
  it("predicts a slower outdoor time from indoor rides than from the same rides outdoors", () => {
    const outdoor = [1, 8, 15, 22, 29].map((d) => ride(d, 4, 140, 500));
    const indoor = outdoor.map((r) => ({ ...r, isVirtual: true }));
    const out = predictTime(outdoor, FRED, NOW)!.movingHours;
    const ind = predictTime(indoor, FRED, NOW)!.movingHours;
    expect(ind).toBeGreaterThan(out * 1.1);
  });
});

describe("challenge grading", () => {
  const rides = demoRides(NOW);
  const m = computeMetrics(rides, DEMO_RIDER, NOW);
  const far = new Date("2027-09-01");

  it("never calls a 300 km day a mere stretch", () => {
    const devil = { distanceKm: 296, elevationM: 4433, cutoffHours: null };
    expect(["epic", "beyond"]).toContain(assessRoute(rides, m, DEMO_RIDER, devil, far, NOW).challenge);
  });

  it("assumes climbing when none is published and says so", () => {
    const a = assessRoute(rides, m, DEMO_RIDER, { distanceKm: 165, elevationM: null, cutoffHours: null }, far, NOW);
    const flat = assessRoute(rides, m, DEMO_RIDER, { distanceKm: 165, elevationM: 0, cutoffHours: null }, far, NOW);
    expect(a.now.gaps.some((g) => g.key === "data")).toBe(true);
    expect(a.now.prediction!.movingHours).toBeGreaterThan(flat.now.prediction!.movingHours);
  });
});

describe("plan", () => {
  const rides = demoRides(NOW);
  const m = computeMetrics(rides, DEMO_RIDER, NOW);

  it("builds a progressive plan that ends on event day", () => {
    const plan = buildPlan(m, FRED, new Date("2027-05-09T07:00:00Z"), NOW);
    expect(plan.weeks.length).toBe(17);
    const last = plan.weeks.at(-1)!;
    expect(last.phase).toBe("event");
    expect(last.sessions.at(-1)!.kind).toBe("event");
    expect(plan.weeks.at(-2)!.phase).toBe("taper");
    const longs = plan.weeks
      .filter((w) => !w.isRecovery && ["base", "build", "peak"].includes(w.phase))
      .map((w) => w.sessions.find((s) => s.kind === "long")!.distanceKm!);
    expect(longs.at(-1)!).toBeGreaterThan(longs[0]);
    expect(plan.weeks.some((w) => w.isRecovery)).toBe(true);
    // Event week starts on the Monday before a Sunday event.
    expect(last.startDate.toISOString().slice(0, 10)).toBe("2027-05-03");
  });

  it("warns when there is too little time", () => {
    const plan = buildPlan(m, FRED, new Date("2027-01-31T07:00:00Z"), NOW);
    expect(plan.warnings.length).toBeGreaterThan(0);
  });

  it("handles a past event", () => {
    expect(buildPlan(m, FRED, new Date("2026-12-01"), NOW).weeks).toHaveLength(0);
  });
});

describe("calibration from a real Paris-Roubaix Challenge", () => {
  const steady = [1, 8, 15, 22, 29].map((d) => ride(d, 4, 110, 900));
  const smooth: RouteDemand = { distanceKm: 170, elevationM: 969, cutoffHours: null };
  const cobbled: RouteDemand = { ...smooth, surfaceFactor: 1.14 };

  it("slows the prediction on cobbles roughly in line with the surface factor", () => {
    const a = predictTime(steady, smooth, NOW)!.movingHours;
    const b = predictTime(steady, cobbled, NOW)!.movingHours;
    expect(b / a).toBeGreaterThan(1.12);
    expect(b / a).toBeLessThan(1.2);
  });

  it("raises the endurance bar on cobbles", () => {
    const m = computeMetrics(steady, {}, NOW);
    const s1 = assess(m, smooth, null).components.endurance;
    const s2 = assess(m, cobbled, null).components.endurance;
    expect(s2).toBeLessThan(s1);
  });

  it("allows more stopped time on longer days", () => {
    expect(elapsedFactor(2)).toBeCloseTo(1.1);
    // 6h38m moving became 8h16m elapsed on the day: a factor of 1.25.
    expect(elapsedFactor(6.63)).toBeGreaterThan(1.2);
    expect(elapsedFactor(12)).toBe(1.25);
  });

  it("fades old long rides instead of dropping them at 8 weeks", () => {
    expect(enduranceCredit(10)).toBe(1);
    expect(enduranceCredit(55)).toBeGreaterThan(enduranceCredit(57) - 0.05);
    expect(enduranceCredit(57)).toBeGreaterThan(0.75);
    expect(enduranceCredit(112)).toBeCloseTo(0.5);
    expect(enduranceCredit(113)).toBe(0);

    const big = ride(50, 8, 200, 700);
    const before = computeMetrics([big], {}, NOW).enduranceCreditKm;
    const later = computeMetrics([big], {}, new Date(NOW.getTime() + 14 * day)).enduranceCreditKm;
    // Two weeks later (64 days old, past the old 8 week cliff) most of the credit remains.
    expect(later).toBeGreaterThan(before * 0.8);
    expect(later).toBeLessThan(before);
  });
});
