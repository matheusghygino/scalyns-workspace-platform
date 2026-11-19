CREATE TABLE IF NOT EXISTS "lead_sources" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lead_sources_workspace_name_unique" ON "lead_sources" USING btree ("workspace_id","name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_sources_workspace_name_index" ON "lead_sources" USING btree ("workspace_id","name");
--> statement-breakpoint
INSERT INTO "lead_sources" ("workspace_id", "name") SELECT "id", 'Meta Ads' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "lead_sources" ("workspace_id", "name") SELECT "id", 'Google Ads' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "lead_sources" ("workspace_id", "name") SELECT "id", 'Google Local Services' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "lead_sources" ("workspace_id", "name") SELECT "id", 'Orgânico' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "lead_sources" ("workspace_id", "name") SELECT "id", 'Website' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "lead_sources" ("workspace_id", "name") SELECT DISTINCT "workspace_id", btrim("source") FROM "leads" WHERE "source" IS NOT NULL AND btrim("source") <> '' ON CONFLICT ("workspace_id", "name") DO NOTHING;
