import { and, eq, notInArray, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { eventRecord, type EventRecord, type EventSource } from "./types";
import { seedSource } from "./seed-source";
import { jsonLdSource } from "./jsonld-source";

export const SOURCES: EventSource[] = [seedSource, jsonLdSource];

export interface IngestReport {
  source: string;
  fetched: number;
  upserted: number;
  skipped: number;
  invalid: { slug: string; error: string }[];
}

async function upsert(rec: EventRecord, source: EventSource): Promise<boolean> {
  const priorities = new Map(SOURCES.map((s) => [s.id, s.priority]));
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: schema.events.id, source: schema.events.source, ownerId: schema.events.ownerId })
      .from(schema.events)
      .where(eq(schema.events.slug, rec.slug))
      .limit(1);
    // An event a rider added for themselves is never touched by ingestion.
    if (existing?.ownerId) return false;
    // A lower priority source never overwrites a record owned by a higher one.
    if (existing && (priorities.get(existing.source) ?? 0) > source.priority) return false;

    const values = {
      slug: rec.slug,
      name: rec.name,
      organiser: rec.organiser,
      url: rec.url,
      status: rec.status,
      country: rec.country.toUpperCase(),
      region: rec.region,
      startTown: rec.startTown,
      lat: rec.lat,
      lng: rec.lng,
      eventDate: rec.date,
      dateConfidence: rec.dateConfidence,
      closedRoads: rec.closedRoads,
      maxGradientPct: rec.maxGradientPct,
      notableClimbs: rec.notableClimbs,
      relatedProRace: rec.relatedProRace,
      notes: rec.notes,
      source: source.id,
      sourceUrls: rec.sourceUrls,
      updatedAt: new Date(),
    };
    const [row] = await tx
      .insert(schema.events)
      .values(values)
      .onConflictDoUpdate({ target: schema.events.slug, set: values })
      .returning({ id: schema.events.id });

    // Routes are upserted by name so rider entries pointing at them survive a re-ingest.
    for (const r of rec.routes) {
      await tx
        .insert(schema.eventRoutes)
        .values({ eventId: row.id, ...r })
        .onConflictDoUpdate({
          target: [schema.eventRoutes.eventId, schema.eventRoutes.name],
          set: {
            distanceKm: r.distanceKm,
            elevationM: r.elevationM,
            cutoffHours: r.cutoffHours,
            surfaceFactor: r.surfaceFactor,
          },
        });
    }
    // Drop routes that disappeared upstream, unless a rider has entered them.
    const names = rec.routes.map((r) => r.name);
    await tx.delete(schema.eventRoutes).where(
      and(
        eq(schema.eventRoutes.eventId, row.id),
        names.length ? notInArray(schema.eventRoutes.name, names) : undefined,
        sql`not exists (select 1 from ${schema.entries} where ${schema.entries.routeId} = ${schema.eventRoutes.id})`,
      ),
    );
    return true;
  });
}

export async function ingest(sources: EventSource[] = SOURCES): Promise<IngestReport[]> {
  const reports: IngestReport[] = [];
  // Highest priority first so curated records are in place before anything else runs.
  for (const source of [...sources].sort((a, b) => b.priority - a.priority)) {
    const report: IngestReport = { source: source.id, fetched: 0, upserted: 0, skipped: 0, invalid: [] };
    const raw = await source.fetch();
    report.fetched = raw.length;
    for (const item of raw) {
      const parsed = eventRecord.safeParse(item);
      if (!parsed.success) {
        report.invalid.push({
          slug: String((item as { slug?: unknown })?.slug ?? "?"),
          error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        });
        continue;
      }
      if (await upsert(parsed.data, source)) report.upserted++;
      else report.skipped++;
    }
    reports.push(report);
  }
  return reports;
}
