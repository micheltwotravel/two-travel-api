ALTER TABLE "experiences" ADD COLUMN "price_cop" integer;--> statement-breakpoint
ALTER TABLE "experiences" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;