/**
 * Weather for an event day from Open-Meteo, which needs no key. Inside the forecast
 * range we show the forecast; further out, what the same week has been like over
 * the last five years.
 */
export interface Outlook {
  kind: "forecast" | "typical";
  /** Afternoon high and early-morning low, in Celsius. */
  highC: number;
  lowC: number;
  /** Coldest morning seen in the sample. Same as lowC for a forecast. */
  coldestC: number;
  /** Chance of a wet day, 0 to 1. */
  rainChance: number;
  rainMm: number;
  /** Strongest sustained wind of the day, km/h. */
  windKmh: number;
  gustKmh: number | null;
  /** Days the figures are drawn from. One for a forecast. */
  sampleDays: number;
}

export interface Daily {
  time: string[];
  temperature_2m_max: (number | null)[];
  temperature_2m_min: (number | null)[];
  precipitation_sum: (number | null)[];
  wind_speed_10m_max: (number | null)[];
  wind_gusts_10m_max?: (number | null)[];
  precipitation_probability_max?: (number | null)[];
}

export const FORECAST_DAYS = 15;
const TYPICAL_YEARS = 5;
const WINDOW_DAYS = 3;
const WET_DAY_MM = 1;
const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const r1 = (v: number) => Math.round(v * 10) / 10;

export function forecastOutlook(daily: Daily, date: string): Outlook | null {
  const i = daily.time.indexOf(date);
  if (i < 0) return null;
  const high = daily.temperature_2m_max[i];
  const low = daily.temperature_2m_min[i];
  const wind = daily.wind_speed_10m_max[i];
  if (high == null || low == null || wind == null) return null; // the far end of the range can be empty
  const mm = daily.precipitation_sum[i] ?? 0;
  const chance = daily.precipitation_probability_max?.[i];
  return {
    kind: "forecast",
    highC: r1(high),
    lowC: r1(low),
    coldestC: r1(low),
    rainChance: chance != null ? chance / 100 : mm >= WET_DAY_MM ? 0.7 : 0.1,
    rainMm: r1(mm),
    windKmh: Math.round(wind),
    gustKmh: daily.wind_gusts_10m_max?.[i] != null ? Math.round(daily.wind_gusts_10m_max[i]!) : null,
    sampleDays: 1,
  };
}

/** Averages the days within a few days of the event's date in each past year. */
export function typicalOutlook(daily: Daily, date: string): Outlook | null {
  const target = new Date(`${date}T00:00:00Z`);
  const picked: number[] = [];
  daily.time.forEach((t, i) => {
    const d = new Date(`${t}T00:00:00Z`);
    const sameYear = Date.UTC(d.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate());
    if (Math.abs(d.getTime() - sameYear) <= WINDOW_DAYS * DAY && daily.temperature_2m_max[i] != null && daily.temperature_2m_min[i] != null) picked.push(i);
  });
  if (picked.length < 7) return null;
  const highs = picked.map((i) => daily.temperature_2m_max[i]!);
  const lows = picked.map((i) => daily.temperature_2m_min[i]!);
  const rain = picked.map((i) => daily.precipitation_sum[i] ?? 0);
  const wind = picked.map((i) => daily.wind_speed_10m_max[i] ?? 0);
  return {
    kind: "typical",
    highC: r1(mean(highs)),
    lowC: r1(mean(lows)),
    coldestC: r1(Math.min(...lows)),
    rainChance: rain.filter((mm) => mm >= WET_DAY_MM).length / rain.length,
    rainMm: r1(mean(rain)),
    windKmh: Math.round(mean(wind)),
    gustKmh: null,
    sampleDays: picked.length,
  };
}

async function getDaily(url: string): Promise<Daily | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  return ((await res.json()) as { daily?: Daily }).daily ?? null;
}

/** Null when the service is unreachable: the prep page still works without weather. */
export async function fetchOutlook(lat: number, lng: number, date: string, now: Date): Promise<Outlook | null> {
  const at = `latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}&timezone=auto`;
  try {
    const daysOut = (new Date(`${date}T00:00:00Z`).getTime() - now.getTime()) / DAY;
    if (daysOut > -1 && daysOut <= FORECAST_DAYS) {
      const daily = await getDaily(
        `https://api.open-meteo.com/v1/forecast?${at}&forecast_days=16&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max`,
      );
      const outlook = daily && forecastOutlook(daily, date);
      if (outlook) return outlook;
    }
    // The archive lags a few days behind, so stop at the last full year.
    const lastYear = now.getUTCFullYear() - 1;
    const md = date.slice(5);
    const start = iso(new Date(new Date(`${lastYear - TYPICAL_YEARS + 1}-${md}T00:00:00Z`).getTime() - WINDOW_DAYS * DAY));
    const end = iso(new Date(new Date(`${lastYear}-${md}T00:00:00Z`).getTime() + WINDOW_DAYS * DAY));
    const daily = await getDaily(
      `https://archive-api.open-meteo.com/v1/archive?${at}&start_date=${start}&end_date=${end}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max`,
    );
    return daily ? typicalOutlook(daily, date) : null;
  } catch {
    return null;
  }
}
