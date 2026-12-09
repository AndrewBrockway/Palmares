CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"sport_type" text NOT NULL,
	"is_virtual" boolean DEFAULT false NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"moving_time_s" integer NOT NULL,
	"elapsed_time_s" integer NOT NULL,
	"distance_m" real NOT NULL,
	"elevation_gain_m" real DEFAULT 0 NOT NULL,
	"avg_watts" real,
	"weighted_avg_watts" real,
	"has_power_meter" boolean DEFAULT false NOT NULL,
	"avg_heart_rate" real,
	"kilojoules" real
);
--> statement-breakpoint
CREATE TABLE "entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"distance_km" real NOT NULL,
	"elevation_m" real,
	"cutoff_hours" real
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"organiser" text,
	"url" text,
	"status" text DEFAULT 'active' NOT NULL,
	"country" text NOT NULL,
	"region" text,
	"start_town" text,
	"lat" real NOT NULL,
	"lng" real NOT NULL,
	"event_date" date,
	"date_confidence" text DEFAULT 'estimated' NOT NULL,
	"closed_roads" boolean,
	"max_gradient_pct" real,
	"notable_climbs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"related_pro_race" text,
	"notes" text,
	"source" text NOT NULL,
	"source_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "strava_tokens" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"scope" text,
	"last_sync_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"strava_athlete_id" bigint,
	"ftp_watts" integer,
	"weight_kg" real,
	"home_lat" real,
	"home_lng" real,
	"home_label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_strava_athlete_id_unique" UNIQUE("strava_athlete_id")
);
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_route_id_event_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."event_routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_routes" ADD CONSTRAINT "event_routes_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strava_tokens" ADD CONSTRAINT "strava_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activities_source_ext_idx" ON "activities" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "activities_user_start_idx" ON "activities" USING btree ("user_id","start_at");--> statement-breakpoint
CREATE UNIQUE INDEX "entries_user_route_idx" ON "entries" USING btree ("user_id","route_id");--> statement-breakpoint
CREATE UNIQUE INDEX "event_routes_event_name_idx" ON "event_routes" USING btree ("event_id","name");