import { describe, expect, it } from "vitest";
import { decodePolyline } from "../atlas/polyline";
import { fitRide, gpxRide, normalisedPower, type TrackPoint } from "./ride-file";

const T0 = Date.parse("2026-06-13T07:30:00Z");

/** A ride north at a steady 8 m/s, one point a second, climbing 1 m every 10 s. */
function points(seconds: number, opts: { watts?: (s: number) => number; stopAt?: number } = {}): TrackPoint[] {
  const out: TrackPoint[] = [];
  let lat = 53.4;
  for (let s = 0; s <= seconds; s++) {
    const stopped = opts.stopAt != null && s > opts.stopAt && s <= opts.stopAt + 300;
    if (!stopped && s > 0) lat += 8 / 111_195;
    out.push({ t: T0 + s * 1000, lat, lng: -2.2, ele: 100 + Math.floor(s / 10), watts: opts.watts ? opts.watts(s) : null, hr: 140 });
  }
  return out;
}

const gpx = (pts: TrackPoint[], extra = "") =>
  `<?xml version="1.0"?><gpx><trk><name>Morning ride</name>${extra}<trkseg>` +
  pts.map((p) => `<trkpt lat="${p.lat}" lon="${p.lng}"><ele>${p.ele}</ele><time>${new Date(p.t!).toISOString()}</time><extensions><power>${p.watts ?? 200}</power><gpxtpx:TrackPointExtension><gpxtpx:hr>${p.hr}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`).join("") +
  `</trkseg></trk></gpx>`;

describe("ride files", () => {
  it("summarises a GPX ride", () => {
    const r = gpxRide(gpx(points(3600)), "file");
    if ("error" in r) throw new Error(r.error);
    expect(r.name).toBe("Morning ride");
    expect(r.startAt).toBe("2026-06-13T07:30:00.000Z");
    expect(r.distanceM).toBeGreaterThan(28_600);
    expect(r.distanceM).toBeLessThan(29_000);
    expect(r.movingTimeS).toBe(3600);
    expect(r.elevationGainM).toBeGreaterThanOrEqual(357);
    expect(r.elevationGainM).toBeLessThanOrEqual(360);
    expect(r.avgWatts).toBe(200);
    expect(r.weightedAvgWatts).toBe(200);
    expect(r.avgHeartRate).toBe(140);
    expect(decodePolyline(r.polyline!).length).toBeLessThanOrEqual(402);
  });

  it("leaves stops out of moving time", () => {
    const r = gpxRide(gpx(points(3600, { stopAt: 1000 })), "file");
    if ("error" in r) throw new Error(r.error);
    expect(r.movingTimeS).toBe(3300);
    expect(r.elapsedTimeS).toBe(3600);
  });

  it("refuses planned routes and other sports", () => {
    expect(gpxRide(`<gpx><trk><trkseg><trkpt lat="53" lon="-2"><ele>10</ele></trkpt><trkpt lat="53.1" lon="-2"></trkpt></trkseg></trk></gpx>`, "f")).toHaveProperty("error");
    expect(gpxRide(gpx(points(600), "<type>running</type>"), "f")).toHaveProperty("error");
    expect(gpxRide("<gpx></gpx>", "f")).toHaveProperty("error");
  });

  it("rewards hard efforts in normalised power", () => {
    const steady = normalisedPower(points(3600, { watts: () => 200 }));
    const surges = normalisedPower(points(3600, { watts: (s) => (Math.floor(s / 60) % 2 ? 350 : 50) }));
    expect(steady).toBe(200);
    expect(surges).toBeGreaterThan(250);
    expect(normalisedPower(points(600, { watts: () => 200 }))).toBeNull();
  });

  it("uses a FIT file's own totals and reads indoor rides", () => {
    const records = points(1800, { watts: () => 210 }).map((p) => ({ timestamp: new Date(p.t!), power: p.watts!, heart_rate: 150 }));
    const r = fitRide(
      { sessions: [{ sport: "cycling", sub_sport: "virtual_activity", start_time: new Date(T0), total_distance: 15_000, total_timer_time: 1790, total_elapsed_time: 1800, total_ascent: 120, avg_power: 210, normalized_power: 215, max_power: 400, avg_heart_rate: 150 }], records },
      "Zwift",
    );
    if ("error" in r) throw new Error(r.error);
    expect(r).toMatchObject({ sportType: "VirtualRide", distanceM: 15_000, movingTimeS: 1790, elevationGainM: 120, weightedAvgWatts: 215, maxWatts: 400, polyline: null, startLat: null });
  });

  it("falls back to the points for an outdoor FIT file without totals", () => {
    const records = points(1800).map((p) => ({ timestamp: new Date(p.t!), position_lat: p.lat!, position_long: p.lng!, altitude: p.ele! }));
    const r = fitRide({ records }, "Saturday");
    if ("error" in r) throw new Error(r.error);
    expect(r.sportType).toBe("Ride");
    expect(r.distanceM).toBeGreaterThan(14_000);
    expect(r.startLat).toBeCloseTo(53.4, 3);
    expect(fitRide({ sessions: [{ sport: "running" }] }, "x")).toHaveProperty("error");
  });
});
