ALTER TABLE "villas" ADD COLUMN "ical_import_urls" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "villas" ADD COLUMN "ical_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "villas" ADD COLUMN "ical_error" text;