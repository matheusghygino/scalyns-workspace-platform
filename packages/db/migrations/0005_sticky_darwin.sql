CREATE TABLE IF NOT EXISTS "pipeline_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#3b82f6' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pipeline_tags" ADD CONSTRAINT "pipeline_tags_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pipeline_tags_workspace_name_unique" ON "pipeline_tags" USING btree ("workspace_id","name");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pipeline_tags_workspace_name_index" ON "pipeline_tags" USING btree ("workspace_id","name");--> statement-breakpoint
INSERT INTO "pipeline_tags" ("workspace_id", "name", "color") SELECT "id", 'hot', '#ef4444' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;--> statement-breakpoint
INSERT INTO "pipeline_tags" ("workspace_id", "name", "color") SELECT "id", 'warm', '#f59e0b' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;--> statement-breakpoint
INSERT INTO "pipeline_tags" ("workspace_id", "name", "color") SELECT "id", 'cold', '#3b82f6' FROM "workspaces" ON CONFLICT ("workspace_id", "name") DO NOTHING;--> statement-breakpoint
INSERT INTO "pipeline_tags" ("workspace_id", "name", "color") SELECT DISTINCT "workspace_id", split_part("tag", '::', 1), COALESCE(NULLIF(split_part("tag", '::', 2), ''), '#3b82f6') FROM "lead_tags" WHERE split_part("tag", '::', 1) <> '' ON CONFLICT ("workspace_id", "name") DO NOTHING;
