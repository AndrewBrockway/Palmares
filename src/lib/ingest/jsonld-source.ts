import { readFile } from "node:fs/promises";
import path from "node:path";
import type { EventSource } from "./types";

/**
 * Spike: pull schema.org Event data that organisers publish as JSON-LD on their own pages.
 *
 * This is deliberately conservative. It only reads URLs listed in
 * src/data/jsonld-sources.json, honours robots.txt, identifies itself, and waits
 * between requests. It is off unless INGEST_ENABLE_JSONLD=1. Check a site's terms
 * before adding it to the list; a licensed feed is always the better answer.
 */
const USER_AGENT = "PalmaresBot/0.1 (event calendar; structured data only)";
const DELAY_MS = 2000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Minimal robots.txt check for the wildcard user agent. */
export function robotsAllows(robotsTxt: string, pathname: string): boolean {
  let applies = false;
  let allowed = true;
  let longest = -1;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") applies = value === "*";
    else if (applies && (key === "disallow" || key === "allow") && value) {
      if (pathname.startsWith(value) && value.length > longest) {
        longest = value.length;
        allowed = key === "allow";
      }
    }
  }
  return allowed;
}

type Json = Record<string, unknown>;

/** Extract schema.org events from a page's JSON-LD blocks. */
export function extractEvents(html: string, pageUrl: string): unknown[] {
  const out: unknown[] = [];
  const blocks = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of blocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      continue;
    }
    const nodes: Json[] = [];
    const walk = (n: unknown) => {
      if (Array.isArray(n)) n.forEach(walk);
      else if (n && typeof n === "object") {
        nodes.push(n as Json);
        walk((n as Json)["@graph"]);
      }
    };
    walk(parsed);
    for (const n of nodes) {
      const types = ([] as unknown[]).concat(n["@type"] ?? []);
      if (!types.some((t) => t === "Event" || t === "SportsEvent")) continue;
      const loc = (n.location ?? {}) as Json;
      const geo = (loc.geo ?? {}) as Json;
      const addr = (loc.address ?? {}) as Json;
      const lat = Number(geo.latitude);
      const lng = Number(geo.longitude);
      const name = typeof n.name === "string" ? n.name : null;
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const start = typeof n.startDate === "string" ? n.startDate.slice(0, 10) : null;
      out.push({
        slug: slugify(name),
        name,
        organiser: typeof (n.organizer as Json)?.name === "string" ? (n.organizer as Json).name : null,
        url: typeof n.url === "string" ? n.url : pageUrl,
        country: typeof addr.addressCountry === "string" ? addr.addressCountry.slice(0, 2).toUpperCase() : "GB",
        region: typeof addr.addressRegion === "string" ? addr.addressRegion : null,
        startTown: typeof addr.addressLocality === "string" ? addr.addressLocality : null,
        lat,
        lng,
        date: start,
        dateConfidence: start ? "confirmed" : "estimated",
        sourceUrls: [pageUrl],
        notes: "Imported from organiser structured data. Route details need adding.",
      });
    }
  }
  return out;
}

export const jsonLdSource: EventSource = {
  id: "jsonld",
  priority: 10,
  async fetch() {
    if (process.env.INGEST_ENABLE_JSONLD !== "1") return [];
    const file = path.join(process.cwd(), "src/data/jsonld-sources.json");
    const urls = JSON.parse(await readFile(file, "utf8")) as string[];
    const robots = new Map<string, string>();
    const results: unknown[] = [];
    for (const raw of urls) {
      const url = new URL(raw);
      if (!robots.has(url.origin)) {
        const res = await fetch(`${url.origin}/robots.txt`, { headers: { "user-agent": USER_AGENT } });
        robots.set(url.origin, res.ok ? await res.text() : "");
        await sleep(DELAY_MS);
      }
      if (!robotsAllows(robots.get(url.origin)!, url.pathname)) {
        console.warn(`[jsonld] robots.txt disallows ${raw}, skipping`);
        continue;
      }
      const res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
      if (res.ok) results.push(...extractEvents(await res.text(), raw));
      else console.warn(`[jsonld] ${raw} returned ${res.status}`);
      await sleep(DELAY_MS);
    }
    return results;
  },
};
