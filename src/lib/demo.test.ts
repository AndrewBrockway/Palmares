import { describe, expect, it } from "vitest";
import { demoEventRides, type DemoEvent } from "./demo";

const NOW = new Date("2026-12-11T10:00:00Z");
const event = (i: number, over: Partial<DemoEvent> = {}): DemoEvent => ({
  id: `e${i}`,
  name: `Event ${i}`,
  lat: 53 + i * 0.2,
  lng: -2,
  country: "GB",
  kind: "sportive",
  eventDate: `2027-${String(3 + (i % 7)).padStart(2, "0")}-${String(1 + ((i * 5) % 27)).padStart(2, "0")}`,
  routes: [
    { id: `e${i}-short`, distanceKm: 80, elevationM: 1100 },
    { id: `e${i}-long`, distanceKm: 160, elevationM: 2600 },
  ],
  ...over,
});
const CATALOGUE = [...Array.from({ length: 16 }, (_, i) => event(i)), event(20, { country: "FR", lat: 45 }), event(21, { country: "BE", lat: 50.8 })];

describe("demo event rides", () => {
  const rides = demoEventRides(CATALOGUE, NOW);

  it("fills the record with past editions, some of them abroad", () => {
    expect(rides.length).toBe(9);
    expect(rides.filter((r) => r.name === "Event 20" || r.name === "Event 21").length).toBeGreaterThan(0);
  });

  it("keeps them before the recent training block and apart from each other", () => {
    const day = 86_400_000;
    for (const r of rides) {
      expect(r.startAt.getTime()).toBeLessThan(NOW.getTime() - 18 * 7 * day);
      expect(r.startAt.getTime()).toBeGreaterThan(NOW.getTime() - 96 * 7 * day);
    }
    for (let i = 1; i < rides.length; i++) expect(rides[i].startAt.getTime() - rides[i - 1].startAt.getTime()).toBeGreaterThanOrEqual(21 * day);
  });

  it("rides about the route distance and is the same every time", () => {
    for (const r of rides) expect([80, 160].some((km) => Math.abs(r.distanceM / 1000 / km - 1) < 0.04)).toBe(true);
    expect(demoEventRides(CATALOGUE, NOW)).toEqual(rides);
  });

  it("copes with an empty catalogue, undated events and a rider's own events", () => {
    expect(demoEventRides([], NOW)).toEqual([]);
    expect(demoEventRides([event(1, { eventDate: null }), event(2, { ownerId: "u" })], NOW)).toEqual([]);
  });
});
