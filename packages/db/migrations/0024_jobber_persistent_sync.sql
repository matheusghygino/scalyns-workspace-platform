CREATE TABLE IF NOT EXISTS "jobber_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid NOT NULL,
	"jobber_id" text NOT NULL,
	"jobber_web_uri" text,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text,
	"is_company" text,
	"is_lead" text,
	"primary_email" text,
	"primary_phone" text,
	"jobber_created_at" timestamp with time zone,
	"jobber_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobber_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid NOT NULL,
	"jobber_id" text NOT NULL,
	"jobber_web_uri" text,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text,
	"request_status" text,
	"source" text,
	"contact_name" text,
	"email" text,
	"phone" text,
	"client_jobber_id" text,
	"client_name" text,
	"jobber_created_at" timestamp with time zone,
	"jobber_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobber_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid NOT NULL,
	"jobber_id" text NOT NULL,
	"jobber_web_uri" text,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"job_number" text,
	"title" text,
	"job_status" text,
	"job_type" text,
	"total" text,
	"client_jobber_id" text,
	"client_name" text,
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"jobber_created_at" timestamp with time zone,
	"jobber_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobber_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid NOT NULL,
	"jobber_id" text NOT NULL,
	"jobber_web_uri" text,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text,
	"visit_status" text,
	"is_complete" text,
	"job_jobber_id" text,
	"job_number" text,
	"client_jobber_id" text,
	"client_name" text,
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"jobber_created_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobber_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid NOT NULL,
	"jobber_id" text NOT NULL,
	"jobber_web_uri" text,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invoice_number" text,
	"invoice_status" text,
	"subject" text,
	"client_jobber_id" text,
	"client_name" text,
	"issued_date" timestamp with time zone,
	"due_date" timestamp with time zone,
	"received_date" timestamp with time zone,
	"jobber_created_at" timestamp with time zone,
	"jobber_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobber_sync_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid NOT NULL,
	"entity" text NOT NULL,
	"last_cursor" text,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobber_crm_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid NOT NULL,
	"jobber_entity" text NOT NULL,
	"jobber_id" text NOT NULL,
	"crm_entity" text NOT NULL,
	"crm_id" uuid NOT NULL,
	"link_source" text DEFAULT 'manual' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_clients" ADD CONSTRAINT "jobber_clients_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_clients" ADD CONSTRAINT "jobber_clients_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_requests" ADD CONSTRAINT "jobber_requests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_requests" ADD CONSTRAINT "jobber_requests_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_jobs" ADD CONSTRAINT "jobber_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_jobs" ADD CONSTRAINT "jobber_jobs_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_visits" ADD CONSTRAINT "jobber_visits_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_visits" ADD CONSTRAINT "jobber_visits_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_invoices" ADD CONSTRAINT "jobber_invoices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_invoices" ADD CONSTRAINT "jobber_invoices_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_sync_state" ADD CONSTRAINT "jobber_sync_state_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_sync_state" ADD CONSTRAINT "jobber_sync_state_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_crm_links" ADD CONSTRAINT "jobber_crm_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "jobber_crm_links" ADD CONSTRAINT "jobber_crm_links_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobber_clients_config_jobber_id_unique" ON "jobber_clients" ("connector_config_id", "jobber_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobber_requests_config_jobber_id_unique" ON "jobber_requests" ("connector_config_id", "jobber_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobber_jobs_config_jobber_id_unique" ON "jobber_jobs" ("connector_config_id", "jobber_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobber_visits_config_jobber_id_unique" ON "jobber_visits" ("connector_config_id", "jobber_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobber_invoices_config_jobber_id_unique" ON "jobber_invoices" ("connector_config_id", "jobber_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobber_sync_state_config_entity_unique" ON "jobber_sync_state" ("connector_config_id", "entity");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jobber_crm_links_jobber_unique" ON "jobber_crm_links" ("connector_config_id", "jobber_entity", "jobber_id", "crm_entity");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobber_clients_workspace_index" ON "jobber_clients" ("workspace_id", "name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobber_requests_workspace_status_index" ON "jobber_requests" ("workspace_id", "request_status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobber_jobs_workspace_status_index" ON "jobber_jobs" ("workspace_id", "job_status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobber_visits_workspace_status_index" ON "jobber_visits" ("workspace_id", "visit_status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobber_invoices_workspace_status_index" ON "jobber_invoices" ("workspace_id", "invoice_status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobber_crm_links_crm_index" ON "jobber_crm_links" ("workspace_id", "crm_entity", "crm_id");
