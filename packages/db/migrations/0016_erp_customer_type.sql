ALTER TABLE "erp_customers" ADD COLUMN IF NOT EXISTS "customer_type" text DEFAULT 'company' NOT NULL;
