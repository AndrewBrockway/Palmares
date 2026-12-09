import { roundCoord } from "./detect";

/** Place lookup for the home picker: UK postcodes via postcodes.io, towns via Open-Meteo. */
export interface Place {
  label: string;
  /** Region and country, shown under the label to tell same-named places apart. */
  detail: string;
  lat: number;
  lng: number;
  /** ISO country code, upper case. */
  country: string;
}

const UK_POSTCODE = /^([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{0,2})?$/i;
const get = async <T,>(url: string): Promise<T | null> => {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  return res.ok ? ((await res.json()) as T) : null;
};

interface Outcode { outcode: string; latitude: number; longitude: number; admin_district: string[]; country: string[] }

/** The outward half only (HX7 of HX7 8AD), so we never hold a street-level location. */
async function outcode(code: string): Promise<Place | null> {
  const d = await get<{ result: Outcode | null }>(`https://api.postcodes.io/outcodes/${encodeURIComponent(code.toUpperCase())}`);
  const r = d?.result;
  if (!r) return null;
  const district = r.admin_district[0];
  return {
    label: district ? `${r.outcode}, ${district}` : r.outcode,
    detail: [r.country[0], "United Kingdom"].filter(Boolean).join(", "),
    lat: roundCoord(r.latitude),
    lng: roundCoord(r.longitude),
    country: "GB",
  };
}

interface Geo { name: string; admin1?: string; admin2?: string; country?: string; country_code?: string; latitude: number; longitude: number }

export async function searchPlaces(query: string): Promise<Place[]> {
  const q = query.trim().slice(0, 60);
  if (q.length < 2) return [];
  try {
    const pc = UK_POSTCODE.exec(q);
    if (pc) {
      const hit = await outcode(pc[1]);
      if (hit) return [hit];
    }
    const d = await get<{ results?: Geo[] }>(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`,
    );
    return (d?.results ?? []).map((r) => ({
      label: r.name,
      detail: [r.admin2 && r.admin2 !== r.name ? r.admin2 : r.admin1, r.country].filter(Boolean).join(", "),
      lat: roundCoord(r.latitude),
      lng: roundCoord(r.longitude),
      country: (r.country_code ?? "").toUpperCase() || "GB",
    }));
  } catch {
    return [];
  }
}

/** A name for a point. Only works in the UK; elsewhere the caller supplies its own. */
export async function placeName(lat: number, lng: number): Promise<string | null> {
  try {
    const d = await get<{ result: { outcode: string }[] | null }>(`https://api.postcodes.io/postcodes?lon=${lng}&lat=${lat}&limit=1&radius=2000`);
    const code = d?.result?.[0]?.outcode;
    return code ? ((await outcode(code))?.label ?? null) : null;
  } catch {
    return null;
  }
}
