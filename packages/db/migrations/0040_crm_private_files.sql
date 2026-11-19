-- Requires 0039 CRM resource access and the existing work_requests table.
-- Composite foreign keys enforce workspace isolation even for direct SQL writes.
CREATE UNIQUE INDEX IF NOT EXISTS "crm_files_leads_workspace_id_unique" ON "leads" ("workspace_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "crm_files_activities_workspace_id_unique" ON "activities" ("workspace_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "crm_files_requests_workspace_id_unique" ON "work_requests" ("workspace_id", "id");
--> statement-breakpoint
CREATE TABLE "crm_files" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE,
  "lead_id" uuid,
  "activity_id" uuid,
  "work_request_id" uuid,
  "storage_key" uuid NOT NULL,
  "file_name" text NOT NULL,
  "content_type" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "checksum_sha256" text NOT NULL,
  "uploaded_by_membership_id" uuid REFERENCES "workspace_memberships" ("id") ON DELETE SET NULL,
  "uploaded_by_user_id" uuid REFERENCES "users" ("id") ON DELETE SET NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "archived_at" timestamptz,
  "archived_by_membership_id" uuid REFERENCES "workspace_memberships" ("id") ON DELETE SET NULL,
  "storage_removed_at" timestamptz,
  CONSTRAINT "crm_files_exactly_one_parent" CHECK (num_nonnulls("lead_id", "activity_id", "work_request_id") = 1),
  CONSTRAINT "crm_files_positive_size" CHECK ("size_bytes" > 0 AND "size_bytes" <= 9007199254740991),
  CONSTRAINT "crm_files_safe_name_length" CHECK (octet_length("file_name") BETWEEN 1 AND 240),
  CONSTRAINT "crm_files_sha256" CHECK ("checksum_sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "crm_files_removed_only_when_archived" CHECK ("storage_removed_at" IS NULL OR "archived_at" IS NOT NULL),
  CONSTRAINT "crm_files_workspace_lead_fk" FOREIGN KEY ("workspace_id", "lead_id") REFERENCES "leads" ("workspace_id", "id") ON DELETE CASCADE,
  CONSTRAINT "crm_files_workspace_activity_fk" FOREIGN KEY ("workspace_id", "activity_id") REFERENCES "activities" ("workspace_id", "id") ON DELETE CASCADE,
  CONSTRAINT "crm_files_workspace_request_fk" FOREIGN KEY ("workspace_id", "work_request_id") REFERENCES "work_requests" ("workspace_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX "crm_files_storage_key_unique" ON "crm_files" ("storage_key");
--> statement-breakpoint
CREATE INDEX "crm_files_workspace_lead_created_index" ON "crm_files" ("workspace_id", "lead_id", "created_at") WHERE "archived_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "crm_files_workspace_activity_created_index" ON "crm_files" ("workspace_id", "activity_id", "created_at") WHERE "archived_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "crm_files_workspace_request_created_index" ON "crm_files" ("workspace_id", "work_request_id", "created_at") WHERE "archived_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "crm_files_workspace_storage_index" ON "crm_files" ("workspace_id") WHERE "storage_removed_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "crm_files_pending_removal_index" ON "crm_files" ("archived_at") WHERE "archived_at" IS NOT NULL AND "storage_removed_at" IS NULL;
--> statement-breakpoint
CREATE TABLE "crm_file_upload_reservations" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE,
  "lead_id" uuid,
  "activity_id" uuid,
  "work_request_id" uuid,
  "reserved_bytes" bigint NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "expires_at" timestamptz NOT NULL,
  CONSTRAINT "crm_file_reservations_exactly_one_parent" CHECK (num_nonnulls("lead_id", "activity_id", "work_request_id") = 1),
  CONSTRAINT "crm_file_reservations_positive_size" CHECK ("reserved_bytes" > 0 AND "reserved_bytes" <= 9007199254740991),
  CONSTRAINT "crm_file_reservations_workspace_lead_fk" FOREIGN KEY ("workspace_id", "lead_id") REFERENCES "leads" ("workspace_id", "id") ON DELETE CASCADE,
  CONSTRAINT "crm_file_reservations_workspace_activity_fk" FOREIGN KEY ("workspace_id", "activity_id") REFERENCES "activities" ("workspace_id", "id") ON DELETE CASCADE,
  CONSTRAINT "crm_file_reservations_workspace_request_fk" FOREIGN KEY ("workspace_id", "work_request_id") REFERENCES "work_requests" ("workspace_id", "id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "crm_file_reservations_workspace_index" ON "crm_file_upload_reservations" ("workspace_id", "expires_at");
--> statement-breakpoint
CREATE INDEX "crm_file_reservations_expiry_index" ON "crm_file_upload_reservations" ("expires_at");
