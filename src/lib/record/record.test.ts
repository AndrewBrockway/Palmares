import { describe, expect, it } from "vitest";
import { dayOfYearGap, findMatches, matchActivity, type MatchActivity, type MatchEvent } from "./match";
import { buildSnapshot, gradeRide } from "./snapshot";
import type { Ride } from "../readiness/engine";

const roubaix: MatchEvent = {
  id: "pr",
  lat: 50.68,
  lng: 3.2,
  eventDate: "2027-04-10",
  routes: [
    { id: "enfer", distanceKm: 170 },
    { id: "mythique", distanceKm: 145 },
    { id: "decouverte", distanceKm: 70 },
  ],
};
// The real ride: Busigny to Roubaix, 172.9 km, 11 April 2026.
const ride: MatchActivity = {
  id: "a1",
  startAt: new Date("2026-04-11T05:07:02Z"),
  distanceM: 172911,
  isVirtual: false,
  sportType: "Ride",
  startLat: 50.034,
  startLng: 3.474,
  endLat: 50.681,
  endLng: 3.206,
};

describe("matching", () => {
  it("matches a point to point event on its finish, to the right route", () => {
    const m = matchActivity(ride, [roubaix]);
    expect(m?.routeId).toBe("enfer");
    expect(m?.nearestKm).toBeLessThan(2);
  });

  it("measures day of year gaps across the year end", () => {
    expect(dayOfYearGap(new Date("2026-12-30"), new Date("2027-01-02"))).toBe(3);
    expect(dayOfYearGap(new Date("2026-04-11"), new Date("2027-04-10"))).toBeLessThanOrEqual(2);
  });

  it("rejects rides at the wrong time of year, too short, indoors or elsewhere", () => {
    expect(matchActivity({ ...ride, startAt: new Date("2026-07-11T05:00:00Z") }, [roubaix])).toBeNull();
    expect(matchActivity({ ...ride, distanceM: 40_000 }, [roubaix])).toBeNull();
    expect(matchActivity({ ...ride, isVirtual: true, sportType: "VirtualRide" }, [roubaix])).toBeNull();
    expect(matchActivity({ ...ride, endLat: 51.48, endLng: -3.18, startLat: 51.48, startLng: -3.18 }, [roubaix])).toBeNull();
  });

  it("skips future rides and picks the closest distance", () => {
    expect(findMatches([ride], [roubaix], new Date("2026-04-01"))).toHaveLength(0);
    const short = { ...ride, id: "a2", distanceM: 146_500 };
    expect(findMatches([short], [roubaix], new Date("2026-12-01"))[0].routeId).toBe("mythique");
  });
});

describe("grading", () => {
  it("grades against the rider's own prediction", () => {
    expect(gradeRide(6.63, 6.7)).toBe("B");
    expect(gradeRide(5.5, 6.7)).toBe("A+");
    expect(gradeRide(9, 6.7)).toBe("E");
  });

  it("snapshots the rider as they were on the eve, excluding the event itself", () => {
    const day = 86_400_000;
    const start = new Date("2026-04-11T05:00:00Z");
    const training: Ride[] = Array.from({ length: 30 }, (_, i) => ({
      startAt: new Date(start.getTime() - (i * 3 + 2) * day),
      movingTimeS: 3 * 3600,
      distanceM: 80_000,
      elevationGainM: 800,
    }));
    const event: Ride = { startAt: start, movingTimeS: 23882, distanceM: 172911, elevationGainM: 969 };
    // A huge ride after the event must not leak into the snapshot.
    const later: Ride = { startAt: new Date(start.getTime() + 5 * day), movingTimeS: 36000, distanceM: 300_000, elevationGainM: 3000 };
    const demand = { distanceKm: 170, elevationM: 969, cutoffHours: null, surfaceFactor: 1.14 };
    const a = buildSnapshot([...training, event], event, {}, demand);
    const b = buildSnapshot([...training, event, later], event, {}, demand);
    expect(b.snapshot).toEqual(a.snapshot);
    expect(a.snapshot.predictedMovingH).not.toBeNull();
    expect(a.grade).not.toBeNull();
    expect(new Date(a.snapshot.takenAt).getTime()).toBeLessThan(start.getTime());
  });

  it("uses the ride's own climbing when the route has no published figure", () => {
    const start = new Date("2026-04-11T05:00:00Z");
    const training: Ride[] = Array.from({ length: 20 }, (_, i) => ({
      startAt: new Date(start.getTime() - (i * 3 + 2) * 86_400_000),
      movingTimeS: 3 * 3600,
      distanceM: 80_000,
      elevationGainM: 500,
    }));
    const event: Ride = { startAt: start, movingTimeS: 23882, distanceM: 172911, elevationGainM: 969 };
    const unknown = buildSnapshot([...training, event], event, {}, { distanceKm: 170, elevationM: null, cutoffHours: null });
    const known = buildSnapshot([...training, event], event, {}, { distanceKm: 170, elevationM: 969, cutoffHours: null });
    expect(unknown.snapshot).toEqual(known.snapshot);
  });
});
