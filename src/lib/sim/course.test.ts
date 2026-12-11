import { describe, expect, it } from "vitest";
import { buildCourse, buildTimeline, hasElevation, momentAt, parseGpx, resample, speedFor, metresBetween, gradeBand } from "./course";

const GPX = `<?xml version="1.0"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="test">
  <metadata><name>Not this one</name></metadata>
  <trk><name><![CDATA[Hardknott & Wrynose]]></name><trkseg>
    <trkpt lat="54.4000" lon="-3.2000"><ele>100.5</ele><time>2026-05-09T07:00:00Z</time></trkpt>
    <trkpt lon="-3.1900" lat="54.4000"><ele>160</ele></trkpt>
    <trkpt lat='54.4000' lon='-3.1800'/>
    <trkpt lat="999" lon="-3.17"><ele>1</ele></trkpt>
  </trkseg></trk>
</gpx>`;

/** A straight road north with a hill profile given as [metres along, elevation]. */
function road(lengthM: number, eleAt: (m: number) => number) {
  const pts = [];
  for (let m = 0; m <= lengthM; m += 10) pts.push({ lat: 54 + m / 111_195, lng: -3, ele: eleAt(m) });
  return pts;
}

describe("gpx", () => {
  it("reads track points whatever the attribute order or quoting", () => {
    const { points } = parseGpx(GPX);
    expect(points).toHaveLength(3);
    expect(points[0]).toEqual({ lat: 54.4, lng: -3.2, ele: 100.5 });
    expect(points[2].ele).toBeNull();
    expect(hasElevation(points)).toBe(false);
  });

  it("falls back to a planned route", () => {
    const { points } = parseGpx(`<gpx><rte><name>Plan</name><rtept lat="51.5" lon="-3.2"><ele>10</ele></rtept><rtept lat="51.6" lon="-3.2"><ele>20</ele></rtept></rte></gpx>`);
    expect(points).toHaveLength(2);
    expect(hasElevation(points)).toBe(true);
  });

  it("returns nothing for a file with no points", () => {
    expect(parseGpx("<gpx></gpx>").points).toEqual([]);
  });
});

describe("course", () => {
  it("resamples to even spacing and keeps the length", () => {
    const pts = resample(road(5000, () => 100));
    expect(pts.length).toBeGreaterThanOrEqual(200);
    expect(pts.length).toBeLessThanOrEqual(201);
    expect(metresBetween(pts[10].lat, pts[10].lng, pts[11].lat, pts[11].lng)).toBeCloseTo(25, 0);
  });

  it("skips the jump left by a paused device", () => {
    const a = road(1000, () => 0);
    const far = road(1000, () => 0).map((p) => ({ ...p, lat: p.lat + 0.5 }));
    expect(resample([...a, ...far]).length).toBeLessThan(85);
  });

  it("measures gradient and climbing on a steady hill", () => {
    const course = buildCourse(resample(road(4000, (m) => 100 + m * 0.05)) as { lat: number; lng: number; ele: number }[])!;
    expect(course.distanceM).toBeGreaterThanOrEqual(3975);
    expect(course.grade[80]).toBeCloseTo(5, 1);
    expect(course.climbM).toBeGreaterThan(185);
    expect(course.climbM).toBeLessThanOrEqual(200);
  });

  it("refuses a route too short to ride", () => {
    expect(buildCourse([])).toBeNull();
  });
});

describe("pace", () => {
  it("gives believable speeds for a 75 kg rider at 200 W", () => {
    const kmh = (g: number) => speedFor(200, g, 84) * 3.6;
    expect(kmh(0)).toBeGreaterThan(30);
    expect(kmh(0)).toBeLessThan(36);
    expect(kmh(8)).toBeGreaterThan(8);
    expect(kmh(8)).toBeLessThan(12);
    expect(kmh(-8)).toBeGreaterThan(60);
    expect(kmh(-15)).toBe(72);
    expect(kmh(20)).toBeGreaterThan(4);
  });

  it("is slower uphill and reaches the end on time", () => {
    const flat = buildCourse(resample(road(10_000, () => 50)) as { lat: number; lng: number; ele: number }[])!;
    const hill = buildCourse(resample(road(10_000, (m) => 50 + m * 0.06)) as { lat: number; lng: number; ele: number }[])!;
    const tf = buildTimeline(flat, 200, 75);
    const th = buildTimeline(hill, 200, 75);
    expect(th.totalS).toBeGreaterThan(tf.totalS * 2);
    const half = momentAt(flat, tf, tf.totalS / 2);
    expect(Math.abs(half.distanceM - 5000)).toBeLessThan(30);
    expect(half.bearing).toBeCloseTo(0, 0);
    expect(momentAt(flat, tf, 1e9).distanceM).toBe(flat.distanceM);
    expect(momentAt(flat, tf, -5).distanceM).toBe(0);
  });

  it("bands gradients the way the profile colours them", () => {
    expect([-4, 1, 4, 7, 12].map(gradeBand)).toEqual(["down", "easy", "steady", "hard", "steep"]);
  });
});
