/**
 * Reads activities.csv from a Strava account export ("Download your data"). Runs in
 * the browser so a large file never has to be uploaded whole.
 */
export interface UploadRide {
  externalId: string;
  name: string;
  sportType: string;
  startAt: string; // ISO
  movingTimeS: number;
  elapsedTimeS: number;
  distanceM: number;
  elevationGainM: number;
  avgWatts: number | null;
  weightedAvgWatts: number | null;
  maxWatts: number | null;
  avgHeartRate: number | null;
  isCommute: boolean;
}

export interface CsvResult {
  rides: UploadRide[];
  /** Rows that were not bike rides: runs, walks, e-bike rides and so on. */
  otherSports: number;
  /** Rows we could not read, usually a date in a language we do not parse. */
  unreadable: number;
}

const CYCLING = new Set(["Ride", "VirtualRide", "GravelRide", "MountainBikeRide"]);
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** RFC 4180: quoted fields may hold commas, doubled quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Strava writes dates as "Apr 11, 2026, 6:02:11 AM", in UTC. */
export function parseStravaDate(s: string): Date | null {
  const m = /^(\w{3})\w* (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)?$/i.exec(s.trim());
  if (m) {
    const month = MONTHS.indexOf(m[1].toLowerCase());
    if (month < 0) return null;
    let hour = Number(m[4]);
    if (m[7]) hour = (hour % 12) + (m[7].toUpperCase() === "PM" ? 12 : 0);
    return new Date(Date.UTC(Number(m[3]), month, Number(m[2]), hour, Number(m[5]), Number(m[6])));
  }
  const iso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(s.trim()) ? new Date(s.trim().replace(" ", "T") + (/[Zz]|[+-]\d{2}:?\d{2}$/.test(s) ? "" : "Z")) : null;
  return iso && !Number.isNaN(iso.getTime()) ? iso : null;
}

const num = (v: string | undefined) => {
  if (v == null || v.trim() === "") return null;
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

export function parseStravaCsv(text: string): CsvResult {
  const rows = parseCsv(text.replace(/^﻿/, ""));
  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  // The export repeats some names. The later column is the precise one: distance in
  // metres where the first is in kilometres, for example.
  const first = (name: string) => header.indexOf(name);
  const last = (name: string) => header.lastIndexOf(name);
  if (first("activity id") < 0 || first("activity date") < 0) {
    throw new Error("This does not look like activities.csv from a Strava export.");
  }
  const distanceInMetres = first("distance") !== last("distance");
  const out: CsvResult = { rides: [], otherSports: 0, unreadable: 0 };
  for (const r of rows.slice(1)) {
    const get = (name: string) => (last(name) >= 0 ? r[last(name)] : undefined);
    const sportType = (get("activity type") ?? "").replace(/\s+/g, "");
    if (!CYCLING.has(sportType)) {
      out.otherSports++;
      continue;
    }
    const startAt = parseStravaDate(get("activity date") ?? "");
    const elapsed = num(get("elapsed time"));
    const distance = num(get("distance"));
    const id = (get("activity id") ?? "").trim();
    if (!startAt || !elapsed || distance == null || !/^\d+$/.test(id)) {
      out.unreadable++;
      continue;
    }
    const weighted = num(get("weighted average power"));
    out.rides.push({
      externalId: id,
      name: (get("activity name") ?? "Ride").slice(0, 200) || "Ride",
      sportType,
      startAt: startAt.toISOString(),
      movingTimeS: Math.round(num(get("moving time")) ?? elapsed),
      elapsedTimeS: Math.round(elapsed),
      distanceM: distanceInMetres ? distance : distance * 1000,
      elevationGainM: num(get("elevation gain")) ?? 0,
      avgWatts: num(get("average watts")),
      weightedAvgWatts: weighted,
      maxWatts: weighted ? num(get("max watts")) : null,
      avgHeartRate: num(get("average heart rate")),
      isCommute: (get("commute") ?? "").trim().toLowerCase() === "true",
    });
  }
  return out;
}
