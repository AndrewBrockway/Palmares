CREATE TABLE "participations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"activity_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"route_id" uuid,
	"route_name" text NOT NULL,
	"route_distance_km" real NOT NULL,
	"route_elevation_m" real,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"grade" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "start_lat" real;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "start_lng" real;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "end_lat" real;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "end_lng" real;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participations" ADD CONSTRAINT "participations_route_id_event_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."event_routes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "participations_user_activity_idx" ON "participations" USING btree ("user_id","activity_id");--> statement-breakpoint
CREATE INDEX "participations_user_status_idx" ON "participations" USING btree ("user_id","status");