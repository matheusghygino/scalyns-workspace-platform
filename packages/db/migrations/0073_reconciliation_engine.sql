CREATE TABLE "jobber_quotes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "connector_config_id" uuid NOT NULL REFERENCES "connector_configs"("id") ON DELETE CASCADE,
  "jobber_id" text NOT NULL,
  "jobber_web_uri" text,
  "raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "synced_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "quote_number" text,
  "title" text,
  "quote_status" text,
  "sent_at" timestamp with time zone,
  "accepted_at" timestamp with time zone,
  "client_jobber_id" text,
  "client_name" text,
  "jobber_created_at" timestamp with time zone,
  "jobber_updated_at" timestamp with time zone
);
CREATE UNIQUE INDEX "jobber_quotes_config_jobber_id_unique" ON "jobber_quotes" ("connector_config_id", "jobber_id");
CREATE INDEX "jobber_quotes_workspace_status_index" ON "jobber_quotes" ("workspace_id", "quote_status");

CREATE TABLE "reconciliation_configs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "enabled" boolean DEFAULT true NOT NULL,
  "mode" text DEFAULT 'assisted' NOT NULL,
  "timezone" text DEFAULT 'UTC' NOT NULL,
  "rules" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_scan_at" timestamp with time zone,
  "scan_lease_token" uuid,
  "scan_lease_until" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_configs_mode_check" CHECK ("mode" in ('observe','assisted','controlled_automatic'))
);
CREATE UNIQUE INDEX "reconciliation_configs_workspace_unique" ON "reconciliation_configs" ("workspace_id");

CREATE TABLE "reconciliation_checkpoints" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "connector_config_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "stream" text NOT NULL,
  "cursor" text,
  "watermark" timestamp with time zone,
  "state" text DEFAULT 'idle' NOT NULL,
  "last_error" text,
  "last_run_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_checkpoints_connection_tenant_fk" FOREIGN KEY ("connector_config_id", "workspace_id") REFERENCES "connector_configs"("id", "workspace_id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "reconciliation_checkpoints_id_workspace_unique" ON "reconciliation_checkpoints" ("id", "workspace_id");
CREATE UNIQUE INDEX "reconciliation_checkpoints_connection_stream_unique" ON "reconciliation_checkpoints" ("connector_config_id", "stream");
CREATE INDEX "reconciliation_checkpoints_workspace_provider_index" ON "reconciliation_checkpoints" ("workspace_id", "provider", "updated_at");

CREATE TABLE "reconciliation_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "connector_config_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "external_event_id" text NOT NULL,
  "event_type" text NOT NULL,
  "entity_type" text NOT NULL,
  "external_entity_id" text,
  "source_version" text,
  "occurred_at" timestamp with time zone NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  "payload_hash" text NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "state" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "failures" integer DEFAULT 0 NOT NULL,
  "max_failures" integer DEFAULT 8 NOT NULL,
  "run_after" timestamp with time zone DEFAULT now() NOT NULL,
  "lease_token" uuid,
  "lease_until" timestamp with time zone,
  "last_error" text,
  "correlation_id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "causation_id" uuid,
  "processed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_events_state_check" CHECK ("state" in ('pending','processing','processed','ignored','failed','dead')),
  CONSTRAINT "reconciliation_events_connection_tenant_fk" FOREIGN KEY ("connector_config_id", "workspace_id") REFERENCES "connector_configs"("id", "workspace_id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "reconciliation_events_id_workspace_unique" ON "reconciliation_events" ("id", "workspace_id");
CREATE UNIQUE INDEX "reconciliation_events_connection_source_unique" ON "reconciliation_events" ("connector_config_id", "external_event_id");
CREATE INDEX "reconciliation_events_claim_index" ON "reconciliation_events" ("state", "run_after", "lease_until");
CREATE INDEX "reconciliation_events_workspace_entity_index" ON "reconciliation_events" ("workspace_id", "provider", "entity_type", "external_entity_id", "occurred_at");
CREATE INDEX "reconciliation_events_workspace_received_index" ON "reconciliation_events" ("workspace_id", "received_at");

CREATE TABLE "reconciliation_identity_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "connector_config_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "external_entity_type" text NOT NULL,
  "external_id" text NOT NULL,
  "crm_entity_type" text NOT NULL,
  "crm_entity_id" uuid NOT NULL,
  "confidence" integer DEFAULT 100 NOT NULL,
  "evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_identity_links_confidence_check" CHECK ("confidence" between 0 and 100),
  CONSTRAINT "reconciliation_identity_links_connection_tenant_fk" FOREIGN KEY ("connector_config_id", "workspace_id") REFERENCES "connector_configs"("id", "workspace_id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "reconciliation_identity_links_id_workspace_unique" ON "reconciliation_identity_links" ("id", "workspace_id");
CREATE UNIQUE INDEX "reconciliation_identity_links_source_unique" ON "reconciliation_identity_links" ("connector_config_id", "provider", "external_entity_type", "external_id");
CREATE INDEX "reconciliation_identity_links_crm_index" ON "reconciliation_identity_links" ("workspace_id", "crm_entity_type", "crm_entity_id");

CREATE TABLE "reconciliation_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "connector_config_id" uuid,
  "provider" text NOT NULL,
  "case_type" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" uuid,
  "external_entity_id" text,
  "contact_id" uuid,
  "lead_id" uuid,
  "activity_id" uuid,
  "work_request_id" uuid,
  "fingerprint" text NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "severity" text DEFAULT 'info' NOT NULL,
  "classification" text,
  "confidence" integer DEFAULT 100 NOT NULL,
  "title" text NOT NULL,
  "summary" text,
  "evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "conflicts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "proposal" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "policy_version" integer DEFAULT 1 NOT NULL,
  "automation_mode" text DEFAULT 'assisted' NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reviewed_by_membership_id" uuid,
  "reviewed_at" timestamp with time zone,
  "resolved_at" timestamp with time zone,
  "applied_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_cases_status_check" CHECK ("status" in ('open','prepared','applied','dismissed','resolved','superseded')),
  CONSTRAINT "reconciliation_cases_severity_check" CHECK ("severity" in ('info','warning','critical')),
  CONSTRAINT "reconciliation_cases_confidence_check" CHECK ("confidence" between 0 and 100),
  CONSTRAINT "reconciliation_cases_connection_tenant_fk" FOREIGN KEY ("connector_config_id", "workspace_id") REFERENCES "connector_configs"("id", "workspace_id"),
  CONSTRAINT "reconciliation_cases_contact_tenant_fk" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contacts"("workspace_id", "id"),
  CONSTRAINT "reconciliation_cases_lead_tenant_fk" FOREIGN KEY ("workspace_id", "lead_id") REFERENCES "leads"("workspace_id", "id")
);
CREATE UNIQUE INDEX "reconciliation_cases_id_workspace_unique" ON "reconciliation_cases" ("id", "workspace_id");
CREATE UNIQUE INDEX "reconciliation_cases_workspace_fingerprint_unique" ON "reconciliation_cases" ("workspace_id", "fingerprint");
CREATE INDEX "reconciliation_cases_workspace_status_updated_index" ON "reconciliation_cases" ("workspace_id", "status", "updated_at");
CREATE INDEX "reconciliation_cases_workspace_type_index" ON "reconciliation_cases" ("workspace_id", "case_type", "severity");
CREATE INDEX "reconciliation_cases_workspace_contact_index" ON "reconciliation_cases" ("workspace_id", "contact_id");
CREATE INDEX "reconciliation_cases_workspace_lead_index" ON "reconciliation_cases" ("workspace_id", "lead_id");
CREATE INDEX "reconciliation_cases_connection_index" ON "reconciliation_cases" ("connector_config_id", "status");

CREATE TABLE "reconciliation_case_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "case_id" uuid NOT NULL,
  "type" text NOT NULL,
  "actor_membership_id" uuid,
  "idempotency_key" text,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_case_events_case_tenant_fk" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "reconciliation_cases"("id", "workspace_id") ON DELETE CASCADE
);
CREATE INDEX "reconciliation_case_events_case_created_index" ON "reconciliation_case_events" ("case_id", "created_at");
CREATE INDEX "reconciliation_case_events_workspace_created_index" ON "reconciliation_case_events" ("workspace_id", "created_at");
CREATE UNIQUE INDEX "reconciliation_case_events_workspace_idempotency_unique" ON "reconciliation_case_events" ("workspace_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL;

CREATE TABLE "reconciliation_effects" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "case_id" uuid,
  "action_type" text NOT NULL,
  "idempotency_key" text NOT NULL,
  "status" text DEFAULT 'applied' NOT NULL,
  "resource_type" text,
  "resource_id" uuid,
  "before" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "after" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "receipt" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "error" text,
  "applied_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "reconciliation_effects_case_tenant_fk" FOREIGN KEY ("case_id", "workspace_id") REFERENCES "reconciliation_cases"("id", "workspace_id")
);
CREATE UNIQUE INDEX "reconciliation_effects_workspace_idempotency_unique" ON "reconciliation_effects" ("workspace_id", "idempotency_key");
CREATE INDEX "reconciliation_effects_case_index" ON "reconciliation_effects" ("case_id", "created_at");
CREATE INDEX "reconciliation_effects_workspace_status_index" ON "reconciliation_effects" ("workspace_id", "status", "updated_at");

INSERT INTO "reconciliation_configs" ("workspace_id") SELECT "id" FROM "workspaces" WHERE "archived_at" IS NULL ON CONFLICT ("workspace_id") DO NOTHING;
