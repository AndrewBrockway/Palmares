import type { RawPoint } from "./course";

/** Position records from a FIT file, as recorded by Garmin, Wahoo and most head units. */
export async function parseFit(bytes: ArrayBuffer): Promise<RawPoint[]> {
  const { default: FitParser } = await import("fit-file-parser");
  const fit = await new FitParser({ force: true, lengthUnit: "m" }).parseAsync(bytes);
  const records = (fit.records ?? []) as { position_lat?: number; position_long?: number; enhanced_altitude?: number; altitude?: number }[];
  const points: RawPoint[] = [];
  for (const r of records) {
    if (typeof r.position_lat !== "number" || typeof r.position_long !== "number") continue;
    if (Math.abs(r.position_lat) > 90 || Math.abs(r.position_long) > 180) continue;
    const ele = r.enhanced_altitude ?? r.altitude;
    points.push({ lat: r.position_lat, lng: r.position_long, ele: typeof ele === "number" && Number.isFinite(ele) ? ele : null });
  }
  return points;
}
