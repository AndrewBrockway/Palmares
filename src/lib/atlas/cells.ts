import { decodePolyline, type Point } from "./polyline";

/**
 * The atlas divides the world into squares on the standard web map grid at zoom 14.
 * In Britain a square is about 1.5 km across, close to a square mile.
 */
export const CELL_ZOOM = 14;
const N = 2 ** CELL_ZOOM;
/** Longer jumps between points are GPS gaps (a ferry, a paused device), not riding. */
const MAX_JUMP_CELLS = 40;

export const cellX = (lng: number) => ((lng + 180) / 360) * N;
export const cellY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * N;
};
export const cellLng = (x: number) => (x / N) * 360 - 180;
export const cellLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;
export const cellKey = (x: number, y: number) => x * N + y;

/** Every square a line passes through, including those between sparse points. */
export function cellsOnLine(points: Point[]): Set<number> {
  const cells = new Set<number>();
  let px = NaN;
  let py = NaN;
  for (const [lat, lng] of points) {
    if (Math.abs(lat) > 85) continue;
    const x = cellX(lng);
    const y = cellY(lat);
    if (!Number.isNaN(px)) {
      const span = Math.max(Math.abs(x - px), Math.abs(y - py));
      if (span <= MAX_JUMP_CELLS) {
        const steps = Math.ceil(span * 3);
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          cells.add(cellKey(Math.floor(px + (x - px) * t), Math.floor(py + (y - py) * t)));
        }
      }
    }
    cells.add(cellKey(Math.floor(x), Math.floor(y)));
    px = x;
    py = y;
  }
  return cells;
}

export interface Track {
  polyline: string;
  startAt: Date;
}

export interface Atlas {
  /** Flat list of x, y, visits, first year, repeated per square. */
  cells: number[];
  squares: number;
  rides: number;
  years: number[];
  /** New squares found in each year. */
  discoveredByYear: Record<number, number>;
  busiest: { visits: number; lat: number; lng: number } | null;
  areaKm2: number;
  bounds: { south: number; west: number; north: number; east: number } | null;
  /** Middle of the most ridden square, a good place to open the map. */
  centre: { lat: number; lng: number } | null;
}

export function buildAtlas(tracks: Track[]): Atlas {
  const visits = new Map<number, number>();
  const firstYear = new Map<number, number>();
  let rides = 0;
  for (const t of tracks) {
    const cells = cellsOnLine(decodePolyline(t.polyline));
    if (!cells.size) continue;
    rides++;
    const year = t.startAt.getUTCFullYear();
    for (const k of cells) {
      visits.set(k, (visits.get(k) ?? 0) + 1);
      const f = firstYear.get(k);
      if (f == null || year < f) firstYear.set(k, year);
    }
  }
  const cells: number[] = [];
  const discoveredByYear: Record<number, number> = {};
  let busiest: Atlas["busiest"] = null;
  let areaKm2 = 0;
  let south = 90, north = -90, west = 180, east = -180;
  const equatorCellKm = 40_075 / N;
  for (const [k, n] of visits) {
    const x = Math.floor(k / N);
    const y = k % N;
    const year = firstYear.get(k)!;
    cells.push(x, y, n, year);
    discoveredByYear[year] = (discoveredByYear[year] ?? 0) + 1;
    const lat = cellLat(y + 0.5);
    const lng = cellLng(x + 0.5);
    const side = equatorCellKm * Math.cos((lat * Math.PI) / 180);
    areaKm2 += side * side;
    if (!busiest || n > busiest.visits) busiest = { visits: n, lat, lng };
    south = Math.min(south, lat);
    north = Math.max(north, lat);
    west = Math.min(west, lng);
    east = Math.max(east, lng);
  }
  return {
    cells,
    squares: visits.size,
    rides,
    years: Object.keys(discoveredByYear).map(Number).sort((a, b) => a - b),
    discoveredByYear,
    busiest,
    areaKm2: Math.round(areaKm2),
    bounds: visits.size ? { south, west, north, east } : null,
    centre: busiest ? { lat: busiest.lat, lng: busiest.lng } : null,
  };
}
