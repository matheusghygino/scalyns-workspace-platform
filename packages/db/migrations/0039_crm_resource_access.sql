-- CRM resource access: General / Team / Personal audiences for pipelines and Work boards.
-- Legacy rows keep their previous exposure until an administrator classifies them
-- (legacy_access = true, visibility = 'workspace'). Children of legacy containers
-- keep the historical owner-based filtering in the application layer.

-- Composite tenant keys required by the new foreign keys.
CREATE UNIQUE INDEX IF NOT EXISTS "teams_workspace_id_id_unique" ON "teams" ("workspace_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workspace_memberships_workspace_id_id_unique" ON "workspace_memberships" ("workspace_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pipelines_workspace_id_id_unique" ON "pipelines" ("workspace_id", "id");
--> statement-breakpoint

-- Pipelines audience columns.
ALTER TABLE "pipelines"
  ADD COLUMN IF NOT EXISTS "visibility" text DEFAULT 'personal' NOT NULL,
  ADD COLUMN IF NOT EXISTS "owner_membership_id" uuid,
  ADD COLUMN IF NOT EXISTS "team_id" uuid,
  ADD COLUMN IF NOT EXISTS "legacy_access" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "pipelines"
SET "visibility" = 'workspace', "legacy_access" = true
WHERE "legacy_access" = false AND "owner_membership_id" IS NULL AND "team_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "pipelines"
  ADD CONSTRAINT "pipelines_audience_check" CHECK ("visibility" in ('workspace', 'team', 'personal') AND ("legacy_access" OR "owner_membership_id" IS NOT NULL) AND (("visibility" = 'team' AND "team_id" IS NOT NULL) OR ("visibility" <> 'team' AND "team_id" IS NULL))),
  ADD CONSTRAINT "pipelines_owner_tenant_fk" FOREIGN KEY ("workspace_id", "owner_membership_id") REFERENCES "workspace_memberships" ("workspace_id", "id"),
  ADD CONSTRAINT "pipelines_team_tenant_fk" FOREIGN KEY ("workspace_id", "team_id") REFERENCES "teams" ("workspace_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pipelines_workspace_audience_index" ON "pipelines" ("workspace_id", "visibility", "team_id", "owner_membership_id", "archived_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pipelines_workspace_default_unique" ON "pipelines" ("workspace_id") WHERE "is_default" AND "visibility" = 'workspace' AND "archived_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pipelines_team_default_unique" ON "pipelines" ("workspace_id", "team_id") WHERE "is_default" AND "visibility" = 'team' AND "archived_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pipelines_personal_default_unique" ON "pipelines" ("workspace_id", "owner_membership_id") WHERE "is_default" AND "visibility" = 'personal' AND "archived_at" IS NULL;
--> statement-breakpoint

-- Independent Work boards.
CREATE TABLE IF NOT EXISTS "work_request_boards" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "color" text,
  "is_default" boolean DEFAULT false NOT NULL,
  "visibility" text DEFAULT 'personal' NOT NULL,
  "owner_membership_id" uuid,
  "team_id" uuid,
  "legacy_access" boolean DEFAULT false NOT NULL,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships" ("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone,
  CONSTRAINT "work_request_boards_audience_check" CHECK ("visibility" in ('workspace', 'team', 'personal') AND ("legacy_access" OR "owner_membership_id" IS NOT NULL) AND (("visibility" = 'team' AND "team_id" IS NOT NULL) OR ("visibility" <> 'team' AND "team_id" IS NULL))),
  CONSTRAINT "work_request_boards_owner_tenant_fk" FOREIGN KEY ("workspace_id", "owner_membership_id") REFERENCES "workspace_memberships" ("workspace_id", "id"),
  CONSTRAINT "work_request_boards_team_tenant_fk" FOREIGN KEY ("workspace_id", "team_id") REFERENCES "teams" ("workspace_id", "id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_request_boards_workspace_id_id_unique" ON "work_request_boards" ("workspace_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_boards_workspace_archived_index" ON "work_request_boards" ("workspace_id", "archived_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_boards_workspace_audience_index" ON "work_request_boards" ("workspace_id", "visibility", "team_id", "owner_membership_id", "archived_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_request_boards_workspace_default_unique" ON "work_request_boards" ("workspace_id") WHERE "is_default" AND "visibility" = 'workspace' AND "archived_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_request_boards_team_default_unique" ON "work_request_boards" ("workspace_id", "team_id") WHERE "is_default" AND "visibility" = 'team' AND "archived_at" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_request_boards_personal_default_unique" ON "work_request_boards" ("workspace_id", "owner_membership_id") WHERE "is_default" AND "visibility" = 'personal' AND "archived_at" IS NULL;
--> statement-breakpoint

-- Backfill: every workspace gets a legacy General board so existing requests keep being reachable.
INSERT INTO "work_request_boards" ("id", "workspace_id", "name", "description", "color", "is_default", "visibility", "owner_membership_id", "team_id", "legacy_access")
SELECT gen_random_uuid(), w."id", 'General', 'Migrated default board for previous work requests', '#2563eb', true, 'workspace', NULL, NULL, true
FROM "workspaces" w
WHERE NOT EXISTS (SELECT 1 FROM "work_request_boards" b WHERE b."workspace_id" = w."id" AND b."legacy_access");
--> statement-breakpoint

ALTER TABLE "work_requests" ADD COLUMN IF NOT EXISTS "board_id" uuid;
--> statement-breakpoint
UPDATE "work_requests" wr
SET "board_id" = b."id"
FROM "work_request_boards" b
WHERE b."workspace_id" = wr."workspace_id" AND b."legacy_access" AND wr."board_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "work_requests" ALTER COLUMN "board_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "work_requests"
  ADD CONSTRAINT "work_requests_board_tenant_fk" FOREIGN KEY ("workspace_id", "board_id") REFERENCES "work_request_boards" ("workspace_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_board_status_index" ON "work_requests" ("workspace_id", "board_id", "status", "archived_at");
--> statement-breakpoint

-- Provision the new permission keys. Role grants are provisioned by the seed at deploy time.
INSERT INTO "permissions" ("key", "description") VALUES
  ('pipelines.read.self', 'read self CRM pipelines'),
  ('pipelines.create.self', 'create self CRM pipelines'),
  ('pipelines.update.self', 'update self CRM pipelines'),
  ('pipelines.archive.self', 'archive self CRM pipelines'),
  ('pipelines.manage_stages.self', 'manage_stages self CRM pipelines'),
  ('pipelines.read.team', 'read team CRM pipelines'),
  ('pipelines.create.team', 'create team CRM pipelines'),
  ('pipelines.update.team', 'update team CRM pipelines'),
  ('pipelines.archive.team', 'archive team CRM pipelines'),
  ('pipelines.manage_stages.team', 'manage_stages team CRM pipelines'),
  ('work_request_boards.read.self', 'read self work request boards'),
  ('work_request_boards.create.self', 'create self work request boards'),
  ('work_request_boards.update.self', 'update self work request boards'),
  ('work_request_boards.archive.self', 'archive self work request boards'),
  ('work_request_boards.read.team', 'read team work request boards'),
  ('work_request_boards.create.team', 'create team work request boards'),
  ('work_request_boards.update.team', 'update team work request boards'),
  ('work_request_boards.archive.team', 'archive team work request boards'),
  ('work_request_boards.read.workspace', 'read workspace work request boards'),
  ('work_request_boards.create.workspace', 'create workspace work request boards'),
  ('work_request_boards.update.workspace', 'update workspace work request boards'),
  ('work_request_boards.archive.workspace', 'archive workspace work request boards'),
  ('leads.create.self', 'Create self leads'),
  ('leads.create.team', 'Create team leads'),
  ('leads.assign.self', 'Assign self leads'),
  ('leads.assign.team', 'Assign team leads'),
  ('leads.assign.workspace', 'Assign workspace leads'),
  ('work_requests.create.self', 'Create self work requests'),
  ('work_requests.create.team', 'Create team work requests')
ON CONFLICT ("key") DO NOTHING;
