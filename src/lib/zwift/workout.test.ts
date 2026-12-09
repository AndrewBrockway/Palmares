import { describe, expect, it } from "vitest";
import { buildWorkout, physicsWatts, secondsOfPower, toZwo, workoutStats } from "./workout";

const ftp = 250;
/** One hour: 20 min easy, 20 min at threshold, 20 min easy. */
const ride = [...Array(1200).fill(150), ...Array(1200).fill(250), ...Array(1200).fill(150)];

describe("ride to workout", () => {
  it("keeps the shape of a full ride as fractions of FTP", () => {
    const w = buildWorkout(ride, ftp, { mode: "full", minutes: 60 })!;
    expect(w.totalS).toBe(3600);
    expect(w.warmupS).toBe(0);
    expect(w.blocks[0].power).toBe(0.6);
    expect(Math.max(...w.blocks.map((b) => b.power))).toBe(1);
    expect(w.blocks.find((b) => b.power === 1)!.durationS).toBeGreaterThanOrEqual(1140);
    expect(w.blocks.length).toBeLessThan(10);
  });
  it("finds the hardest stretch and adds ramps", () => {
    const w = buildWorkout(ride, ftp, { mode: "hardest", minutes: 20 })!;
    expect(w.sourceFromS).toBeGreaterThanOrEqual(1185);
    expect(w.sourceFromS).toBeLessThanOrEqual(1215);
    expect(w.warmupS).toBe(300);
    expect(w.totalS).toBe(20 * 60 + 600);
    expect(w.intensity).toBeGreaterThan(0.95);
  });
  it("squeezes a ride to a shorter session with the same pattern", () => {
    const w = buildWorkout(ride, ftp, { mode: "scaled", minutes: 30 })!;
    expect(w.totalS - 600).toBeGreaterThan(29 * 60);
    expect(w.totalS - 600).toBeLessThan(31 * 60);
    expect(w.blocks.every((b) => b.durationS >= 30)).toBe(true);
    expect(Math.max(...w.blocks.map((b) => b.power))).toBe(1);
  });
  it("keeps a long ride to a readable number of blocks", () => {
    const long = Array.from({ length: 6 * 3600 }, (_, i) => 180 + 90 * Math.sin(i / 200));
    expect(buildWorkout(long, ftp, { mode: "full", minutes: 0 })!.blocks.length).toBeLessThanOrEqual(120);
  });
  it("refuses rides that are too short, or a rider with no FTP", () => {
    expect(buildWorkout(Array(600).fill(200), ftp, { mode: "full", minutes: 0 })).toBeNull();
    expect(buildWorkout(ride, 0, { mode: "full", minutes: 0 })).toBeNull();
  });
  it("scores intensity and stress", () => {
    expect(workoutStats([{ durationS: 3600, power: 1 }])).toEqual({ totalS: 3600, intensity: 1, stress: 100 });
  });
  it("writes a Zwift workout file and escapes the name", () => {
    const w = buildWorkout(ride, ftp, { mode: "hardest", minutes: 20 })!;
    const z = toZwo('Hell & "back" <2026>', "From a real ride", w);
    expect(z).toContain("<name>Hell &amp; &quot;back&quot; &lt;2026&gt;</name>");
    expect(z).toContain("<sportType>bike</sportType>");
    expect(z).toMatch(/<Warmup Duration="300" PowerLow="0.45" PowerHigh="0.75"\/>/);
    expect(z).toMatch(/<SteadyState Duration="\d+" Power="1.00"\/>/);
    expect(z).toMatch(/<Cooldown Duration="300"/);
  });
});

describe("power from a recording", () => {
  it("uses the meter, drops stops and unflagged pauses", () => {
    const s = {
      time: { data: [0, 1, 2, 3, 600, 601, 602] },
      watts: { data: [200, 210, null, 220, 230, 240, 250] },
      moving: { data: [true, true, false, true, true, true, true] },
    };
    const r = secondsOfPower(s, 85)!;
    expect(r.measured).toBe(true);
    expect(r.watts).toEqual([200, 210, 230, 240]);
  });
  it("estimates from speed and gradient without a meter", () => {
    const n = 100;
    const s = {
      time: { data: Array.from({ length: n }, (_, i) => i) },
      velocity_smooth: { data: Array(n).fill(4) },
      grade_smooth: { data: Array(n).fill(8) },
    };
    const r = secondsOfPower(s, 85)!;
    expect(r.measured).toBe(false);
    expect(r.watts[0]).toBeGreaterThan(270);
    expect(r.watts[0]).toBeLessThan(330);
  });
  it("gives nothing downhill and returns null without usable streams", () => {
    expect(physicsWatts(15, -8, 85)).toBe(0);
    expect(secondsOfPower({ time: { data: [0, 1, 2] } }, 85)).toBeNull();
  });
});
