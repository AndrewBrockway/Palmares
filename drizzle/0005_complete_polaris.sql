ALTER TABLE "events" ADD COLUMN "kind" text DEFAULT 'sportive' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "owner_id" uuid;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "finish_town" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "finish_lat" real;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "finish_lng" real;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;