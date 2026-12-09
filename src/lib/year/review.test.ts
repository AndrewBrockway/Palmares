import { describe, expect, it } from "vitest";
import { buildYear, yearsWithRides, type YearRide } from "./review";

let seq = 0;
const ride = (date: string, km: number, o: Partial<YearRide> = {}): YearRide => ({
  id: String(++seq),
  name: `Ride ${seq}`,
  startAt: new Date(`${date}T09:00:00Z`),
  movingTimeS: (km / 25) * 3600,
  distanceM: km * 1000,
  elevationGainM: km * 10,
  sportType: "Ride",
  isVirtual: false,
  ...o,
});

describe("year in review", () => {
  const rides = [
    ride("2025-03-01", 100),
    ride("2025-09-01", 300),
    ride("2026-03-01", 50),
    ride("2026-03-02", 50),
    ride("2026-03-03", 170, { elevationGainM: 3000 }),
    ride("2026-06-10", 40, { isVirtual: true, sportType: "VirtualRide" }),
    ride("2026-11-20", 60),
  ];

  it("totals a finished year and compares with the whole year before", () => {
    const r = buildYear(rides, 2026, null, new Date("2027-02-01T00:00:00Z"));
    expect(r.inProgress).toBe(false);
    expect(r.totals.rides).toBe(5);
    expect(Math.round(r.totals.km)).toBe(370);
    expect(r.totals.activeDays).toBe(5);
    expect(Math.round(r.previous!.km)).toBe(400);
    expect(r.longestStreak).toBe(3);
    expect(r.bestMonth).toBe(2);
    expect(r.months[2].km).toBeCloseTo(270);
    expect(r.longest?.km).toBe(170);
    expect(r.hilliest?.climbM).toBe(3000);
    expect(r.rides100km).toBe(1);
    expect(r.rides100mi).toBe(1);
    expect(Math.round(r.indoor.km)).toBe(40);
    expect(r.weekdays.reduce((a, b) => a + b, 0)).toBeCloseTo(r.totals.hours);
  });
  it("compares an unfinished year with the same point last year", () => {
    const r = buildYear(rides, 2026, null, new Date("2026-07-01T00:00:00Z"));
    expect(r.inProgress).toBe(true);
    expect(r.totals.rides).toBe(4); // November has not happened yet
    expect(Math.round(r.previous!.km)).toBe(100); // September 2025 is excluded
    expect(r.headlines[0]).toContain("at this point last year");
  });
  it("draws a weekly fitness curve that peaks after the big block", () => {
    const r = buildYear(rides, 2026, null, new Date("2027-02-01T00:00:00Z"));
    expect(r.fitness.length).toBeGreaterThanOrEqual(52);
    expect(r.peakFitness!.date.getUTCMonth()).toBe(2);
  });
  it("lists years newest first and copes with an empty one", () => {
    expect(yearsWithRides(rides)).toEqual([2026, 2025]);
    const r = buildYear(rides, 2023, null, new Date("2027-02-01T00:00:00Z"));
    expect(r.totals.rides).toBe(0);
    expect(r.bestMonth).toBeNull();
    expect(r.previous).toBeNull();
  });
});
