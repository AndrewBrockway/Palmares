import { describe, expect, it } from "vitest";
import { forecastOutlook, typicalOutlook, type Daily } from "./weather";
import { kitList, type KitInput } from "./kit";
import { travelPlan } from "./travel";

const base: KitInput = {
  outlook: null, distanceKm: 120, elevationM: 1500, maxGradientPct: null, surfaceFactor: 1,
  elapsedHours: 6, country: "GB", abroad: false, month: 5,
};
const names = (xs: { item: string }[]) => xs.map((x) => x.item).join(" | ");

describe("weather outlook", () => {
  const daily: Daily = {
    time: ["2026-12-10", "2026-12-11", "2026-12-12"],
    temperature_2m_max: [11.6, 5.2, null],
    temperature_2m_min: [5.2, -2.6, null],
    precipitation_sum: [7.8, 0, null],
    wind_speed_10m_max: [24.2, 10, null],
    wind_gusts_10m_max: [51, 22, null],
    precipitation_probability_max: [90, 5, null],
  };
  it("reads one day from a forecast", () => {
    expect(forecastOutlook(daily, "2026-12-10")).toMatchObject({ kind: "forecast", highC: 11.6, lowC: 5.2, rainChance: 0.9, windKmh: 24, gustKmh: 51 });
  });
  it("gives up on an empty or missing day", () => {
    expect(forecastOutlook(daily, "2026-12-12")).toBeNull();
    expect(forecastOutlook(daily, "2027-01-01")).toBeNull();
  });
  it("averages the same week across past years", () => {
    const time: string[] = [];
    const max: number[] = [];
    const min: number[] = [];
    const rain: number[] = [];
    for (const y of [2024, 2025]) {
      for (let d = 1; d <= 31; d++) {
        time.push(`${y}-05-${String(d).padStart(2, "0")}`);
        max.push(y === 2024 ? 14 : 18);
        min.push(d === 10 && y === 2024 ? 1 : 7);
        rain.push(d % 2 ? 3 : 0);
      }
    }
    const o = typicalOutlook({ time, temperature_2m_max: max, temperature_2m_min: min, precipitation_sum: rain, wind_speed_10m_max: max }, "2027-05-10")!;
    expect(o.sampleDays).toBe(14); // 7 to 13 May in two years
    expect(o.highC).toBe(16);
    expect(o.coldestC).toBe(1);
    expect(o.rainChance).toBeCloseTo(8 / 14);
  });
});

describe("kit list", () => {
  it("dresses for a cold wet start", () => {
    const k = kitList({ ...base, outlook: { kind: "forecast", highC: 8, lowC: 2, coldestC: 2, rainChance: 0.8, rainMm: 9, windKmh: 35, gustKmh: 60, sampleDays: 1 } });
    expect(names(k.wear)).toMatch(/Thermal base layer.*Winter gloves.*waterproof/);
    expect(names(k.bike)).toMatch(/mudguard.*Shallow wheels/);
  });
  it("dresses for heat and adds salt", () => {
    const k = kitList({ ...base, outlook: { kind: "typical", highC: 29, lowC: 17, coldestC: 15, rainChance: 0.05, rainMm: 0.2, windKmh: 12, gustKmh: null, sampleDays: 35 } });
    expect(names(k.wear)).toContain("Summer jersey");
    expect(names(k.carry)).toContain("Sun cream");
    expect(names(k.fuel)).toContain("Electrolyte");
    expect(names(k.wear)).not.toContain("waterproof");
  });
  it("adds route-specific kit for cobbles, steep ramps, mountains and long days", () => {
    const warm = { kind: "typical" as const, highC: 22, lowC: 15, coldestC: 14, rainChance: 0, rainMm: 0, windKmh: 10, gustKmh: null, sampleDays: 35 };
    const k = kitList({ ...base, outlook: warm, surfaceFactor: 1.14, maxGradientPct: 30, elevationM: 3500, elapsedHours: 10 });
    expect(names(k.bike)).toMatch(/Low gears.*30 mm.*lights/);
    expect(names(k.carry)).toMatch(/descents.*third inner tube/);
    expect(k.fuel[0].item).toBe("540 to 810 g of carbohydrate over the day");
  });
  it("adds paperwork abroad, with a medical certificate for France", () => {
    expect(names(kitList({ ...base, abroad: true, country: "FR" }).paperwork)).toMatch(/Passport.*Medical certificate/);
    expect(names(kitList(base).paperwork)).not.toContain("Passport");
  });
  it("still gives a list with no weather", () => {
    expect(kitList(base).wear[0].why).toContain("No weather outlook");
  });
});

describe("travel", () => {
  const manchester = { lat: 53.48, lng: -2.24 };
  it("suggests riding to a start on the doorstep", () => {
    expect(travelPlan(manchester, { lat: 53.55, lng: -2.2, startTown: "Bury" }).mode).toBe("ride");
  });
  it("makes the Lakes a day trip and Cardiff a stay-over", () => {
    expect(travelPlan(manchester, { lat: 54.43, lng: -2.96, startTown: "Grasmere" }).mode).toBe("drive");
    const far = travelPlan(manchester, { lat: 51.48, lng: -3.18, startTown: "Cardiff" });
    expect(far.mode).toBe("drive-stay");
    expect(far.crossing).toBe(false);
  });
  it("knows Roubaix needs a crossing and the Alps are a flight away", () => {
    const roubaix = travelPlan(manchester, { lat: 50.69, lng: 3.17, startTown: "Roubaix" });
    expect(roubaix.crossing).toBe(true);
    expect(roubaix.advice.join(" ")).toContain("Channel Tunnel");
    expect(travelPlan(manchester, { lat: 45.05, lng: 6.03, startTown: "Bourg d'Oisans" }).mode).toBe("fly-or-drive");
  });
  it("treats Ireland as a crossing from Britain, and mainland to mainland as none", () => {
    expect(travelPlan(manchester, { lat: 53.35, lng: -6.26, startTown: "Dublin" }).crossing).toBe(true);
    expect(travelPlan({ lat: 48.85, lng: 2.35 }, { lat: 50.69, lng: 3.17, startTown: "Roubaix" }).crossing).toBe(false);
  });
});
