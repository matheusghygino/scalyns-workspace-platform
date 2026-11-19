ALTER TABLE "jobber_jobs" ADD COLUMN IF NOT EXISTS "total_amount" numeric(14,2);
ALTER TABLE "jobber_jobs" ADD COLUMN IF NOT EXISTS "currency" text;

CREATE TABLE IF NOT EXISTS "jobber_sync_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "connector_config_id" uuid NOT NULL REFERENCES "connector_configs"("id") ON DELETE cascade,
  "trigger" text DEFAULT 'manual' NOT NULL,
  "status" text DEFAULT 'running' NOT NULL,
  "account_jobber_id" text,
  "fetched_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "projection_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "errors" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "jobber_sync_runs_connector_started_index" ON "jobber_sync_runs" ("connector_config_id", "started_at");
CREATE INDEX IF NOT EXISTS "jobber_sync_runs_workspace_status_index" ON "jobber_sync_runs" ("workspace_id", "status");

CREATE TABLE IF NOT EXISTS "jobber_crm_operations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "connector_config_id" uuid NOT NULL REFERENCES "connector_configs"("id") ON DELETE cascade,
  "jobber_entity" text NOT NULL,
  "jobber_id" text NOT NULL,
  "operation" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "crm_entity" text,
  "crm_id" uuid,
  "last_error" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "processed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "jobber_crm_operations_unique" ON "jobber_crm_operations" ("connector_config_id", "jobber_entity", "jobber_id", "operation");
CREATE INDEX IF NOT EXISTS "jobber_crm_operations_workspace_status_index" ON "jobber_crm_operations" ("workspace_id", "status");
