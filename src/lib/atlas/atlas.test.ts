import { describe, expect, it } from "vitest";
import { decodePolyline, encodePolyline, type Point } from "./polyline";
import { buildAtlas, cellLat, cellLng, cellX, cellY, cellsOnLine } from "./cells";
import { demoHistory, demoRides, demoTrack } from "../demo";

describe("polyline", () => {
  it("decodes the reference example", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ]);
  });
  it("round trips", () => {
    const pts: Point[] = [[53.48, -2.24], [53.5, -2.2], [-33.9, 151.2]];
    expect(decodePolyline(encodePolyline(pts))).toEqual(pts);
  });
});

describe("atlas squares", () => {
  it("maps a square back to where it came from", () => {
    const x = Math.floor(cellX(-2.24));
    const y = Math.floor(cellY(53.48));
    expect(cellLng(x + 0.5)).toBeCloseTo(-2.24, 1);
    expect(cellLat(y + 0.5)).toBeCloseTo(53.48, 1);
  });
  it("fills the squares between sparse points", () => {
    // About 20 km due east: roughly 13 squares at this latitude, with only two points.
    const cells = cellsOnLine([[53.48, -2.24], [53.48, -1.94]]);
    expect(cells.size).toBeGreaterThanOrEqual(13);
    expect(cells.size).toBeLessThanOrEqual(15);
  });
  it("ignores jumps too long to be riding", () => {
    expect(cellsOnLine([[53.48, -2.24], [48.85, 2.35]]).size).toBe(2);
  });
  it("counts rides per square and the year each was first ridden", () => {
    const line = encodePolyline([[53.48, -2.24], [53.48, -2.2]]);
    const a = buildAtlas([
      { polyline: line, startAt: new Date("2025-05-01") },
      { polyline: line, startAt: new Date("2024-05-01") },
      { polyline: encodePolyline([[51.5, -0.1]]), startAt: new Date("2026-01-01") },
    ]);
    expect(a.rides).toBe(3);
    expect(a.busiest?.visits).toBe(2);
    expect(a.years).toEqual([2024, 2026]);
    expect(a.discoveredByYear[2026]).toBe(1);
    expect(a.cells.length).toBe(a.squares * 4);
  });
  it("gives the demo rider a map", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    const rides = [...demoRides(now), ...demoHistory(now)];
    const tracks = rides.flatMap((r) => {
      const polyline = demoTrack(r);
      return polyline ? [{ polyline, startAt: r.startAt }] : [];
    });
    const a = buildAtlas(tracks);
    expect(a.squares).toBeGreaterThan(500);
    expect(a.years.length).toBeGreaterThanOrEqual(2);
    expect(rides.filter((r) => r.isVirtual).every((r) => demoTrack(r) === null)).toBe(true);
  });
});
