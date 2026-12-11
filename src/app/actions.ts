"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { DEMO_RIDER, demoEventRides, demoHistory, demoRides, demoTrack } from "@/lib/demo";
import { listEvents } from "@/lib/data";
import { clearSession, currentUser, setSession } from "@/lib/session";
import { deauthorize, importHistory, syncActivities } from "@/lib/strava/client";
import { homeFromRides, storeHome, type HomeResult } from "@/lib/home/service";
import { placeName } from "@/lib/home/places";
import { addDemoEntry, addToRecord, detectParticipations, setStatus } from "@/lib/record/service";
import { canSeeRoute, createOwnEvent, deleteOwnEvent, ownEventInput, updateOwnEvent } from "@/lib/events/own";

export async function startDemo() {
  const [user] = await db
    .insert(schema.users)
    .values({ ...DEMO_RIDER, isDemo: true })
    .returning({ id: schema.users.id });
  const now = new Date();
  // The demo calendar is laid out in whole weeks back from a Monday, so that club
  // rides fall on Sundays whatever day the demo is started.
  const monday = new Date(now);
  monday.setUTCHours(0, 0, 0, 0);
  monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7));
  // Past editions of catalogue events, so the palmarès is not empty. They replace
  // whatever else the rider would have done that day.
  const eventRides = demoEventRides(await listEvents(), now);
  const eventDays = new Set(eventRides.map((r) => r.startAt.toISOString().slice(0, 10)));
  const rides = [
    ...[...demoRides(monday), ...demoHistory(monday)].filter((r) => r.startAt.getTime() < now.getTime() && !eventDays.has(r.startAt.toISOString().slice(0, 10))),
    ...eventRides,
  ];
  const saved = await db
    .insert(schema.activities)
    .values(
      rides.map((r) => ({
        userId: user.id,
        source: "demo",
        externalId: `${user.id}:${r.externalId}`,
        name: r.name,
        sportType: r.sportType,
        isVirtual: r.isVirtual ?? false,
        startAt: r.startAt,
        movingTimeS: r.movingTimeS,
        elapsedTimeS: Math.round(r.movingTimeS * 1.08),
        distanceM: r.distanceM,
        elevationGainM: r.elevationGainM,
        avgWatts: r.avgWatts ?? null,
        weightedAvgWatts: r.weightedAvgWatts ?? null,
        hasPowerMeter: true,
        maxWatts: r.maxWatts ?? null,
        isCommute: r.isCommute ?? false,
        startLat: r.away?.[0] ?? null,
        startLng: r.away?.[1] ?? null,
      })),
    )
    .returning({ id: schema.activities.id });
  // Rows come back in insert order, so each id lines up with its ride.
  const tracks = rides.flatMap((r, i) => {
    const polyline = demoTrack(r);
    return polyline ? [{ activityId: saved[i].id, polyline }] : [];
  });
  if (tracks.length) await db.insert(schema.activityTracks).values(tracks);
  // Oldest first: each entry is graded against the rider's form on the eve.
  const first = rides.length - eventRides.length;
  for (const [i, r] of eventRides.entries()) await addDemoEntry(user.id, saved[first + i].id, r.routeId, r.paceFactor);
  await setSession(user.id);
  redirect("/");
}

export async function logout() {
  await clearSession();
  redirect("/");
}

const optionalNumber = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().min(min).max(max).nullable());

const settingsSchema = z.object({
  ftpWatts: optionalNumber(50, 600),
  weightKg: optionalNumber(30, 200),
});

export async function saveSettings(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/");
  const parsed = settingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/settings?error=1");
  const d = parsed.data;
  await db
    .update(schema.users)
    .set({ ftpWatts: d.ftpWatts == null ? null : Math.round(d.ftpWatts), weightKg: d.weightKg })
    .where(eq(schema.users.id, user.id));
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

const homeSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  label: z.string().trim().min(1).max(80).optional(),
});

/** Set home from a search result, or from the browser's location when no label is given. */
export async function setHome(input: unknown): Promise<HomeResult> {
  const user = await currentUser();
  if (!user) return { error: "Sign in first." };
  const parsed = homeSchema.safeParse(input);
  if (!parsed.success) return { error: "That place could not be saved." };
  const { lat, lng } = parsed.data;
  const label = parsed.data.label ?? (await placeName(lat, lng)) ?? "My location";
  const saved = await storeHome(user.id, lat, lng, label);
  revalidatePath("/", "layout");
  return saved;
}

export async function detectHomeFromRides(): Promise<HomeResult> {
  const user = await currentUser();
  if (!user) return { error: "Sign in first." };
  const saved = await homeFromRides(user.id, user.stravaAthleteId != null);
  revalidatePath("/", "layout");
  return saved;
}

export async function toggleEntry(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/");
  const routeId = z.string().uuid().parse(formData.get("routeId"));
  const slug = z.string().parse(formData.get("slug"));
  if (!(await canSeeRoute(user.id, routeId))) redirect("/events");
  const where = and(eq(schema.entries.userId, user.id), eq(schema.entries.routeId, routeId));
  const [existing] = await db.select({ id: schema.entries.id }).from(schema.entries).where(where);
  if (existing) await db.delete(schema.entries).where(where);
  else await db.insert(schema.entries).values({ userId: user.id, routeId });
  revalidatePath("/", "layout");
  redirect(`/events/${slug}`);
}

/** Record that the rider holds a place on this route, or that they no longer do. */
export async function setSignedUp(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/");
  const routeId = z.string().uuid().parse(formData.get("routeId"));
  const slug = z.string().parse(formData.get("slug"));
  const signedUp = formData.get("signedUp") === "1";
  if (!(await canSeeRoute(user.id, routeId))) redirect("/events");
  await db
    .insert(schema.entries)
    .values({ userId: user.id, routeId, signedUp })
    .onConflictDoUpdate({ target: [schema.entries.userId, schema.entries.routeId], set: { signedUp } });
  revalidatePath("/", "layout");
  redirect(`/events/${slug}`);
}

/** Removes the rider and everything we hold about them, and revokes Strava access. */
export async function deleteAccount() {
  const user = await currentUser();
  if (!user) redirect("/");
  if (user.stravaAthleteId) await deauthorize(user.id);
  await db.delete(schema.users).where(eq(schema.users.id, user.id));
  await clearSession();
  redirect("/");
}

async function requireUser() {
  const user = await currentUser();
  if (!user) redirect("/");
  return user;
}

/** Pull Strava history, five years or all of it, then look for past events in it. */
export async function importStravaHistory(formData: FormData) {
  const user = await requireUser();
  if (!user.stravaAthleteId) redirect("/settings?error=no_strava");
  const all = formData.get("range") === "all";
  let rides = 0;
  let found = 0;
  try {
    rides = await importHistory(user.id, all ? null : 5);
    found = await detectParticipations(user.id);
  } catch (e) {
    console.error("[import history]", e instanceof Error ? e.message : e);
    redirect("/settings?error=import_failed");
  }
  revalidatePath("/", "layout");
  redirect(`/settings?imported=${rides}&found=${found}`);
}

/** Fetch only the rides added since the last sync. */
export async function refreshStrava() {
  const user = await requireUser();
  if (!user.stravaAthleteId) redirect("/settings?error=no_strava");
  let rides = 0;
  let found = 0;
  try {
    rides = await syncActivities(user.id);
    found = await detectParticipations(user.id);
  } catch (e) {
    console.error("[refresh]", e instanceof Error ? e.message : e);
    redirect("/settings?error=import_failed");
  }
  revalidatePath("/", "layout");
  redirect(`/settings?synced=${rides}&found=${found}`);
}

const uploadRide = z.object({
  externalId: z.string().regex(/^\d{1,20}$/),
  name: z.string().min(1).max(200),
  sportType: z.enum(["Ride", "VirtualRide", "GravelRide", "MountainBikeRide"]),
  startAt: z.iso.datetime(),
  movingTimeS: z.number().int().min(1).max(7 * 86_400),
  elapsedTimeS: z.number().int().min(1).max(14 * 86_400),
  distanceM: z.number().min(0).max(3_000_000),
  elevationGainM: z.number().min(0).max(60_000),
  avgWatts: z.number().min(0).max(2500).nullable(),
  weightedAvgWatts: z.number().min(0).max(2500).nullable(),
  maxWatts: z.number().min(0).max(3000).nullable(),
  avgHeartRate: z.number().min(0).max(260).nullable(),
  isCommute: z.boolean(),
});

/**
 * Store one batch of rides read from a Strava export file in the browser. Rides we
 * already hold from the Strava API are skipped, since that copy is richer.
 */
export async function uploadRides(batch: unknown): Promise<{ added: number; skipped: number }> {
  const user = await requireUser();
  const rides = z.array(uploadRide).max(500).parse(batch);
  if (!rides.length) return { added: 0, skipped: 0 };
  const held = new Set(
    (
      await db
        .select({ externalId: schema.activities.externalId })
        .from(schema.activities)
        .where(
          and(
            eq(schema.activities.userId, user.id),
            eq(schema.activities.source, "strava"),
            inArray(schema.activities.externalId, rides.map((r) => r.externalId)),
          ),
        )
    ).map((r) => r.externalId),
  );
  const fresh = rides.filter((r) => !held.has(r.externalId));
  if (!fresh.length) return { added: 0, skipped: rides.length };
  const inserted = await db
    .insert(schema.activities)
    .values(
      fresh.map((r) => ({
        userId: user.id,
        source: "upload",
        // Scoped to the rider, so nobody can claim an activity id that is not theirs.
        externalId: `${user.id}:${r.externalId}`,
        name: r.name,
        sportType: r.sportType,
        isVirtual: r.sportType === "VirtualRide",
        startAt: new Date(r.startAt),
        movingTimeS: r.movingTimeS,
        elapsedTimeS: r.elapsedTimeS,
        distanceM: r.distanceM,
        elevationGainM: r.elevationGainM,
        avgWatts: r.avgWatts,
        weightedAvgWatts: r.weightedAvgWatts,
        hasPowerMeter: r.weightedAvgWatts != null,
        maxWatts: r.maxWatts,
        avgHeartRate: r.avgHeartRate,
        isCommute: r.isCommute,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: schema.activities.id });
  return { added: inserted.length, skipped: rides.length - inserted.length };
}

/** Called once after the last batch of an upload. */
export async function finishUpload(): Promise<{ found: number }> {
  const user = await requireUser();
  const found = await detectParticipations(user.id);
  revalidatePath("/", "layout");
  return { found };
}

export async function rescanRecord() {
  const user = await requireUser();
  const found = await detectParticipations(user.id);
  revalidatePath("/", "layout");
  redirect(`/record?found=${found}`);
}

export async function confirmParticipation(formData: FormData) {
  const user = await requireUser();
  await setStatus(user.id, z.string().uuid().parse(formData.get("id")), "confirmed");
  revalidatePath("/", "layout");
  redirect("/record");
}

export async function dismissParticipation(formData: FormData) {
  const user = await requireUser();
  await setStatus(user.id, z.string().uuid().parse(formData.get("id")), "dismissed");
  revalidatePath("/", "layout");
  redirect("/record");
}

export async function addRideToRecord(formData: FormData) {
  const user = await requireUser();
  const activityId = z.string().uuid().safeParse(formData.get("activityId"));
  const routeId = z.string().uuid().safeParse(formData.get("routeId"));
  if (!activityId.success || !routeId.success) redirect("/record?error=pick_both");
  if (!(await canSeeRoute(user.id, routeId.data))) redirect("/record?error=pick_both");
  const id = await addToRecord(user.id, activityId.data, routeId.data);
  revalidatePath("/", "layout");
  redirect(`/record/${id}`);
}

/**
 * Add an event of the rider's own, or change one they added. The rider always
 * comes from the session, and only the owner can change or remove an event.
 */
export async function saveOwnEvent(input: unknown, slug?: string): Promise<{ error: string }> {
  const user = await currentUser();
  if (!user) redirect("/");
  const parsed = ownEventInput.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  let target = slug;
  if (slug) {
    if (!(await updateOwnEvent(user.id, z.string().max(120).parse(slug), parsed.data))) return { error: "That event is not yours to change." };
  } else {
    target = await createOwnEvent(user.id, parsed.data);
  }
  // A ride already done on that day and course goes forward for the palmarès.
  await detectParticipations(user.id);
  revalidatePath("/", "layout");
  redirect(`/events/${target}`);
}

export async function removeOwnEvent(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/");
  await deleteOwnEvent(user.id, z.string().max(120).parse(formData.get("slug")));
  revalidatePath("/", "layout");
  redirect("/events");
}
