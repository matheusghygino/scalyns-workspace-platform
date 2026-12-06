ALTER TABLE "reconciliation_effects" ADD COLUMN "reverted_at" timestamp with time zone;

CREATE TABLE "reconciliation_notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "case_id" uuid NOT NULL,
  "channel" text DEFAULT 'slack' NOT NULL,
  "target" text,
  "dedupe_key" text NOT NULL,
  "state" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_error" text,
  "sent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_notifications_case_tenant_fk" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "reconciliation_cases"("id", "workspace_id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "reconciliation_notifications_workspace_dedupe_unique" ON "reconciliation_notifications" ("workspace_id", "dedupe_key");
CREATE INDEX "reconciliation_notifications_state_index" ON "reconciliation_notifications" ("state", "created_at");

CREATE TABLE "reconciliation_scan_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "mode" text DEFAULT 'incremental' NOT NULL,
  "state" text DEFAULT 'pending' NOT NULL,
  "request_key" text NOT NULL,
  "requested_by_membership_id" uuid,
  "lease_token" uuid,
  "lease_until" timestamp with time zone,
  "result" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "error" text,
  "requested_at" timestamp with time zone DEFAULT now() NOT NULL,
  "started_at" timestamp with time zone,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_scan_runs_mode_check" CHECK ("mode" in ('incremental','full')),
  CONSTRAINT "reconciliation_scan_runs_state_check" CHECK ("state" in ('pending','running','succeeded','failed','cancelled'))
);
CREATE UNIQUE INDEX "reconciliation_scan_runs_id_workspace_unique" ON "reconciliation_scan_runs" ("id", "workspace_id");
CREATE UNIQUE INDEX "reconciliation_scan_runs_workspace_request_unique" ON "reconciliation_scan_runs" ("workspace_id", "request_key");
CREATE INDEX "reconciliation_scan_runs_state_run_index" ON "reconciliation_scan_runs" ("state", "requested_at", "lease_until");
CREATE INDEX "reconciliation_scan_runs_workspace_created_index" ON "reconciliation_scan_runs" ("workspace_id", "created_at");
