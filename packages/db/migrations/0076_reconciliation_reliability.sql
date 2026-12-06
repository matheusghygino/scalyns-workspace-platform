ALTER TABLE "reconciliation_checkpoints" ADD COLUMN "last_success_at" timestamp with time zone;
ALTER TABLE "reconciliation_checkpoints" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;
ALTER TABLE "reconciliation_checkpoints" ADD COLUMN "coverage" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "reconciliation_checkpoints" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;

ALTER TABLE "reconciliation_events" ADD COLUMN "scan_run_id" uuid;
ALTER TABLE "reconciliation_events" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;
CREATE INDEX "reconciliation_events_scan_run_index" ON "reconciliation_events" ("scan_run_id", "state");

ALTER TABLE "reconciliation_cases" ADD COLUMN "case_class" text DEFAULT 'data_quality' NOT NULL;
ALTER TABLE "reconciliation_cases" ADD COLUMN "objective" text;
ALTER TABLE "reconciliation_cases" ADD COLUMN "priority" text DEFAULT 'normal' NOT NULL;
ALTER TABLE "reconciliation_cases" ADD COLUMN "owner_membership_id" uuid;
ALTER TABLE "reconciliation_cases" ADD COLUMN "due_at" timestamp with time zone;
ALTER TABLE "reconciliation_cases" ADD COLUMN "last_evidence_at" timestamp with time zone;
ALTER TABLE "reconciliation_cases" ADD COLUMN "rule_version" integer DEFAULT 1 NOT NULL;
ALTER TABLE "reconciliation_cases" ADD COLUMN "status_reason" text;
ALTER TABLE "reconciliation_cases" ADD COLUMN "superseded_by_case_id" uuid;
ALTER TABLE "reconciliation_cases" ADD COLUMN "last_scan_run_id" uuid;
CREATE INDEX "reconciliation_cases_workspace_class_status_index" ON "reconciliation_cases" ("workspace_id", "case_class", "status", "updated_at");
CREATE INDEX "reconciliation_cases_workspace_owner_due_index" ON "reconciliation_cases" ("workspace_id", "owner_membership_id", "due_at");
ALTER TABLE "reconciliation_cases" ADD CONSTRAINT "reconciliation_cases_case_class_check"
  CHECK ("case_class" in ('data_quality','commercial_intent','service_request','sla','task','complaint','financial','contact_only'));
ALTER TABLE "reconciliation_cases" ADD CONSTRAINT "reconciliation_cases_priority_check"
  CHECK ("priority" in ('low','normal','high','urgent'));

ALTER TABLE "reconciliation_scan_runs" ADD COLUMN "trigger" text DEFAULT 'requested' NOT NULL;
ALTER TABLE "reconciliation_scan_runs" ADD COLUMN "scope" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "reconciliation_scan_runs" ADD COLUMN "coverage" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "reconciliation_scan_runs" DROP CONSTRAINT "reconciliation_scan_runs_mode_check";
ALTER TABLE "reconciliation_scan_runs" ADD CONSTRAINT "reconciliation_scan_runs_mode_check"
  CHECK ("mode" in ('incremental','full','reprocess'));
ALTER TABLE "reconciliation_scan_runs" ADD CONSTRAINT "reconciliation_scan_runs_trigger_check"
  CHECK ("trigger" in ('requested','scheduled','direct','reprocess'));

ALTER TABLE "reconciliation_effects" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;
ALTER TABLE "reconciliation_effects" ADD CONSTRAINT "reconciliation_effects_status_check"
  CHECK ("status" in ('pending','applied','failed','reverted','unknown'));

CREATE TABLE "reconciliation_case_references" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "case_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "reference_type" text NOT NULL,
  "external_id" text NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_case_references_case_tenant_fk"
    FOREIGN KEY ("case_id", "workspace_id") REFERENCES "reconciliation_cases" ("id", "workspace_id") ON DELETE cascade
);
CREATE UNIQUE INDEX "reconciliation_case_references_case_unique"
  ON "reconciliation_case_references" ("case_id", "provider", "reference_type", "external_id");
CREATE INDEX "reconciliation_case_references_lookup_index"
  ON "reconciliation_case_references" ("workspace_id", "provider", "reference_type", "external_id");

CREATE TABLE "reconciliation_evidence" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "case_id" uuid NOT NULL,
  "source_provider" text NOT NULL,
  "source_type" text NOT NULL,
  "source_id" text,
  "occurred_at" timestamp with time zone,
  "observed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "fingerprint" text NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_evidence_case_tenant_fk"
    FOREIGN KEY ("case_id", "workspace_id") REFERENCES "reconciliation_cases" ("id", "workspace_id") ON DELETE cascade
);
CREATE UNIQUE INDEX "reconciliation_evidence_case_fingerprint_unique"
  ON "reconciliation_evidence" ("case_id", "fingerprint");
CREATE INDEX "reconciliation_evidence_case_observed_index"
  ON "reconciliation_evidence" ("case_id", "observed_at");

CREATE TABLE "reconciliation_event_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "event_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "payload_hash" text NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "source_version" text,
  "occurred_at" timestamp with time zone NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_event_revisions_event_tenant_fk"
    FOREIGN KEY ("event_id", "workspace_id") REFERENCES "reconciliation_events" ("id", "workspace_id") ON DELETE cascade
);
CREATE UNIQUE INDEX "reconciliation_event_revisions_event_revision_unique"
  ON "reconciliation_event_revisions" ("event_id", "revision");
CREATE INDEX "reconciliation_event_revisions_workspace_event_index"
  ON "reconciliation_event_revisions" ("workspace_id", "event_id", "revision");