import { z } from "zod";

export const routeRecord = z.object({
  name: z.string().min(1),
  distanceKm: z.number().positive(),
  elevationM: z.number().nonnegative().nullable().default(null),
  cutoffHours: z.number().positive().nullable().default(null),
  surfaceFactor: z.number().min(1).max(2).default(1),
});

export const eventRecord = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  organiser: z.string().nullable().default(null),
  url: z.string().url().nullable().default(null),
  status: z.enum(["active", "discontinued", "uncertain"]).default("active"),
  country: z.string().length(2),
  region: z.string().nullable().default(null),
  startTown: z.string().nullable().default(null),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  dateConfidence: z.enum(["confirmed", "estimated"]).default("estimated"),
  closedRoads: z.boolean().nullable().default(null),
  maxGradientPct: z.number().positive().nullable().default(null),
  notableClimbs: z.array(z.string()).default([]),
  routes: z.array(routeRecord).default([]),
  relatedProRace: z.string().nullable().default(null),
  sourceUrls: z.array(z.string()).default([]),
  notes: z.string().nullable().default(null),
});

export type EventRecord = z.infer<typeof eventRecord>;

/**
 * An ingestion source. Add a licensed feed, an organiser submission queue or a
 * scraper by implementing this and registering it in sources.ts.
 */
export interface EventSource {
  /** Stored on each event as provenance. */
  id: string;
  /** Higher priority sources may overwrite records owned by lower ones, never the reverse. */
  priority: number;
  fetch(): Promise<unknown[]>;
}
