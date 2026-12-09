import { describe, expect, it } from "vitest";
import { classifyRides, classifyRider, type ProfileRide } from "./rider-type";

const ride = (o: Partial<ProfileRide> & { day: number; km: number }): ProfileRide => ({
  startAt: new Date(Date.UTC(2026, 0, 5 + o.day, 9)), // day 0 is a Monday
  movingTimeS: (o.km / 25) * 3600,
  distanceM: o.km * 1000,
  elevationGainM: o.km * 10,
  sportType: "Ride",
  isVirtual: false,
  ...o,
});
const many = (count: number, f: (i: number) => ProfileRide) => Array.from({ length: count }, (_, i) => f(i));

describe("rider type", () => {
  it("needs enough rides before it commits", () => {
    expect(classifyRides([ride({ day: 0, km: 50 })], null).primary.key).toBe("newcomer");
  });
  it("names a climber from metres per kilometre", () => {
    const t = classifyRides(many(20, (i) => ride({ day: i * 3, km: 60, elevationGainM: 60 * 22 })), null);
    expect(t.primary.key).toBe("climber");
  });
  it("names a zwifter from indoor hours", () => {
    const t = classifyRides(many(20, (i) => ride({ day: i * 3, km: 30, isVirtual: i % 5 !== 0, sportType: i % 5 ? "VirtualRide" : "Ride" })), null);
    expect(t.primary.key).toBe("zwifter");
  });
  it("spots unflagged commutes as paired short weekday rides", () => {
    const rides = many(30, (i) => ride({ day: Math.floor(i / 2) * 7 + 1, km: 9 })); // two each Tuesday
    const t = classifyRides(rides, null);
    expect(t.primary.key).toBe("commuter");
    expect(t.traits.find((x) => x.key === "commuter")!.evidence).toContain("30 commutes");
  });
  it("names a sprinter only with a power meter and a threshold", () => {
    const rides = many(12, (i) => ride({ day: i * 2, km: 40, maxWatts: 1150 }));
    expect(classifyRides(rides, 240).primary.key).toBe("sprinter");
    const blind = classifyRides(rides, null).traits.find((x) => x.key === "sprinter")!;
    expect(blind.measured).toBe(false);
    expect(blind.score).toBe(0);
  });
  it("names a randonneur with a rouleur streak for a diet of long rides", () => {
    const t = classifyRides(many(12, (i) => ride({ day: i * 7 + 2, km: 170 })), null);
    expect([t.primary.key, t.secondary?.key].sort()).toEqual(["randonneur", "rouleur"]);
  });
  it("falls back to all-rounder when nothing stands out", () => {
    const t = classifyRides(many(20, (i) => ride({ day: i * 2, km: 45 })), null);
    expect(t.primary.key).toBe("all-rounder");
    expect(t.secondary).toBeNull();
  });
  it("only looks at the chosen window", () => {
    const old = many(20, (i) => ride({ day: i - 800, km: 60, elevationGainM: 2000 }));
    expect(classifyRider(old, null, new Date(Date.UTC(2026, 5, 1))).primary.key).toBe("newcomer");
  });
});
