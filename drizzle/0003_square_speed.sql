CREATE TABLE "activity_tracks" (
	"activity_id" uuid PRIMARY KEY NOT NULL,
	"polyline" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "max_watts" real;--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "is_commute" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "activity_tracks" ADD CONSTRAINT "activity_tracks_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;