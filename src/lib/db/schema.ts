import {
  pgTable,
  text,
  integer,
  bigint,
  real,
  boolean,
  timestamp,
  date,
  jsonb,
  uuid,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  stravaAthleteId: bigint("strava_athlete_id", { mode: "number" }).unique(),
  // Rider settings. All optional: the engine falls back to estimates.
  ftpWatts: integer("ftp_watts"),
  weightKg: real("weight_kg"),
  homeLat: real("home_lat"),
  homeLng: real("home_lng"),
  homeLabel: text("home_label"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stravaTokens = pgTable("strava_tokens", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // AES-256-GCM encrypted with TOKEN_ENCRYPTION_KEY
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  scope: text("scope"),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  /** Activities Strava's webhook told us about that the rider has not fetched yet. */
  waitingIds: jsonb("waiting_ids").$type<number[]>().notNull().default([]),
  /** Last webhook event for this rider: proof that Strava tells us about new rides. */
  webhookAt: timestamp("webhook_at", { withTimezone: true }),
  /** A history import that stopped at the API limit: where to carry on from. */
  importFrom: timestamp("import_from", { withTimezone: true }),
  importPage: integer("import_page"),
});

/** The app's latest reading of Strava's API allowance. One row, shared by all riders. */
export const stravaUsage = pgTable("strava_usage", {
  id: text("id").primaryKey().default("app"),
  shortUsed: integer("short_used").notNull(),
  shortLimit: integer("short_limit").notNull(),
  dayUsed: integer("day_used").notNull(),
  dayLimit: integer("day_limit").notNull(),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
  blockedUntil: timestamp("blocked_until", { withTimezone: true }),
});

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: text("source").notNull(), // 'strava' | 'demo' (garmin later)
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    sportType: text("sport_type").notNull(), // Ride, VirtualRide, GravelRide...
    isVirtual: boolean("is_virtual").notNull().default(false),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    movingTimeS: integer("moving_time_s").notNull(),
    elapsedTimeS: integer("elapsed_time_s").notNull(),
    distanceM: real("distance_m").notNull(),
    elevationGainM: real("elevation_gain_m").notNull().default(0),
    avgWatts: real("avg_watts"),
    weightedAvgWatts: real("weighted_avg_watts"),
    hasPowerMeter: boolean("has_power_meter").notNull().default(false),
    avgHeartRate: real("avg_heart_rate"),
    kilojoules: real("kilojoules"),
    // Start and finish, used to match rides to events. Null for indoor rides.
    startLat: real("start_lat"),
    startLng: real("start_lng"),
    endLat: real("end_lat"),
    endLng: real("end_lng"),
    /** Peak power, only kept from a real power meter. Feeds the sprinter trait. */
    maxWatts: real("max_watts"),
    isCommute: boolean("is_commute").notNull().default(false),
  },
  (t) => [
    uniqueIndex("activities_source_ext_idx").on(t.source, t.externalId),
    index("activities_user_start_idx").on(t.userId, t.startAt),
  ],
);

/**
 * The ride's GPS line as an encoded polyline. Kept apart from activities so the
 * pages that only need ride summaries never load it.
 */
export const activityTracks = pgTable("activity_tracks", {
  activityId: uuid("activity_id")
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  polyline: text("polyline").notNull(),
});

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  organiser: text("organiser"),
  url: text("url"),
  status: text("status").notNull().default("active"), // active | discontinued | uncertain
  country: text("country").notNull(),
  region: text("region"),
  startTown: text("start_town"),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  eventDate: date("event_date"), // null when not announced
  dateConfidence: text("date_confidence").notNull().default("estimated"), // confirmed | estimated
  closedRoads: boolean("closed_roads"),
  maxGradientPct: real("max_gradient_pct"),
  notableClimbs: jsonb("notable_climbs").$type<string[]>().notNull().default([]),
  relatedProRace: text("related_pro_race"),
  notes: text("notes"),
  // Provenance: which ingestion source owns this record and where the facts came from.
  /** sportive | charity | audax | gravel | trail | club | other */
  kind: text("kind").notNull().default("sportive"),
  /** Set when a rider added the event for themselves. Only they can see it. */
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
  // Where a point-to-point ride ends. Null for a loop back to the start.
  finishTown: text("finish_town"),
  finishLat: real("finish_lat"),
  finishLng: real("finish_lng"),
  source: text("source").notNull(),
  sourceUrls: jsonb("source_urls").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const eventRoutes = pgTable(
  "event_routes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    distanceKm: real("distance_km").notNull(),
    elevationM: real("elevation_m"),
    cutoffHours: real("cutoff_hours"),
    /** Time multiplier for cobbles or gravel; 1 is smooth tarmac. */
    surfaceFactor: real("surface_factor").notNull().default(1),
  },
  (t) => [uniqueIndex("event_routes_event_name_idx").on(t.eventId, t.name)],
);

/** A rider's intent to ride an event route. Becomes the system of record once ridden. */
export const entries = pgTable(
  "entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    routeId: uuid("route_id")
      .notNull()
      .references(() => eventRoutes.id, { onDelete: "cascade" }),
    /** False while the rider is only aiming at the event; true once they hold a place. */
    signedUp: boolean("signed_up").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("entries_user_route_idx").on(t.userId, t.routeId)],
);

/**
 * Snapshot of the rider going into an event, taken from rides before the eve. Frozen
 * when the participation is created so later model changes never rewrite history.
 */
export interface ReadinessSnapshot {
  modelVersion: string;
  takenAt: string; // the eve the snapshot describes
  ftpWatts: number | null;
  score: number;
  band: string;
  components: { endurance: number; climbing: number; fitness: number };
  gaps: string[];
  ctl: number;
  atl: number;
  form: number;
  enduranceCreditKm: number;
  weeklyHours: number;
  weeklyClimbM: number;
  predictedMovingH: number | null;
  predictedElapsedH: number | null;
  predictionConfidence: string | null;
}

/**
 * A rider's ride of an event: the system of record. Created as "suggested" by the
 * matcher, or "confirmed" when added by hand. Only confirmed rows are in the record.
 */
export const participations = pgTable(
  "participations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Deleting the activity on Strava removes the participation too: Strava's terms
    // require that we honour deletions of their data.
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    routeId: uuid("route_id").references(() => eventRoutes.id, { onDelete: "set null" }),
    // Route details copied at the time, so the record survives catalogue edits.
    routeName: text("route_name").notNull(),
    routeDistanceKm: real("route_distance_km").notNull(),
    routeElevationM: real("route_elevation_m"),
    status: text("status").notNull(), // suggested | confirmed | dismissed
    source: text("source").notNull(), // auto | manual
    snapshot: jsonb("snapshot").$type<ReadinessSnapshot>().notNull(),
    grade: text("grade"), // A+ A B C D E, or null when no prediction was possible
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("participations_user_activity_idx").on(t.userId, t.activityId),
    index("participations_user_status_idx").on(t.userId, t.status),
  ],
);

