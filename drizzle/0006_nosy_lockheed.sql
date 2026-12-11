CREATE TABLE "strava_usage" (
	"id" text PRIMARY KEY DEFAULT 'app' NOT NULL,
	"short_used" integer NOT NULL,
	"short_limit" integer NOT NULL,
	"day_used" integer NOT NULL,
	"day_limit" integer NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	"blocked_until" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "strava_tokens" ADD COLUMN "waiting_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "strava_tokens" ADD COLUMN "webhook_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "strava_tokens" ADD COLUMN "import_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "strava_tokens" ADD COLUMN "import_page" integer;