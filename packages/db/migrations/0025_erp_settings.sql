CREATE TABLE IF NOT EXISTS "erp_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_legal_name" text,
	"company_display_name" text,
	"tax_id" text,
	"billing_email" text,
	"phone" text,
	"address" text,
	"default_currency" text DEFAULT 'BRL' NOT NULL,
	"quote_prefix" text DEFAULT 'ORC' NOT NULL,
	"order_prefix" text DEFAULT 'PED' NOT NULL,
	"invoice_prefix" text DEFAULT 'INV' NOT NULL,
	"next_quote_number" integer DEFAULT 1 NOT NULL,
	"next_order_number" integer DEFAULT 1 NOT NULL,
	"next_invoice_number" integer DEFAULT 1 NOT NULL,
	"default_payment_terms" text DEFAULT 'due_on_receipt' NOT NULL,
	"default_invoice_notes" text,
	"default_invoice_footer" text,
	"default_due_days" integer DEFAULT 0 NOT NULL,
	"allow_negative_stock" boolean DEFAULT false NOT NULL,
	"automatic_stock_movement" text DEFAULT 'manual_only' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "erp_settings" ADD CONSTRAINT "erp_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "erp_settings_workspace_unique" ON "erp_settings" ("workspace_id");
