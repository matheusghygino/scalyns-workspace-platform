CREATE TABLE IF NOT EXISTS "erp_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"item_type" text DEFAULT 'product' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"sku" text,
	"description" text,
	"category" text,
	"unit" text DEFAULT 'each' NOT NULL,
	"sales_price" numeric(14, 2),
	"cost_price" numeric(14, 2),
	"currency" text DEFAULT 'BRL' NOT NULL,
	"track_inventory" boolean DEFAULT false NOT NULL,
	"reorder_point" integer,
	"barcode" text,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "erp_items" ADD CONSTRAINT "erp_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "erp_items_workspace_sku_unique" ON "erp_items" ("workspace_id", "sku") WHERE "sku" IS NOT NULL AND "archived_at" IS NULL;
