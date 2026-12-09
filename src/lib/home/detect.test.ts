import { describe, expect, it } from "vitest";
import { detectHome } from "./detect";

const now = new Date("2026-12-01T00:00:00Z");
const at = (lat: number | null, lng: number | null, daysAgo = 30) => ({ startAt: new Date(now.getTime() - daysAgo * 86_400_000), startLat: lat, startLng: lng });

describe("home detection", () => {
  it("picks the busiest start, to the nearest kilometre or so", () => {
    const rides = [
      ...Array.from({ length: 12 }, (_, i) => at(53.7401 + i * 0.0003, -2.0112)),
      ...Array.from({ length: 4 }, () => at(54.43, -2.96)), // weekends away
      ...Array.from({ length: 20 }, () => at(null, null)), // indoor
    ];
    expect(detectHome(rides, now)).toEqual({ lat: 53.74, lng: -2.01, rides: 12 });
  });
  it("ignores an old address", () => {
    const rides = [...Array.from({ length: 30 }, () => at(51.5, -0.1, 900)), ...Array.from({ length: 6 }, () => at(53.48, -2.24))];
    expect(detectHome(rides, now)?.lat).toBe(53.48);
  });
  it("declines to guess from a handful of rides", () => {
    expect(detectHome([at(53.48, -2.24), at(53.48, -2.24)], now)).toBeNull();
  });
});
