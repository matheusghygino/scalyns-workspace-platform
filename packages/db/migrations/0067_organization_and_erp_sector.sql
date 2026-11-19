ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "sector" text;
--> statement-breakpoint
ALTER TABLE "erp_customers" ADD COLUMN IF NOT EXISTS "sector" text;
--> statement-breakpoint
ALTER TABLE "erp_vendors" ADD COLUMN IF NOT EXISTS "sector" text;
