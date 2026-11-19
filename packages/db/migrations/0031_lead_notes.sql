CREATE TABLE IF NOT EXISTS "lead_notes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "lead_id" uuid NOT NULL REFERENCES "leads"("id") ON DELETE cascade,
  "body" text NOT NULL,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "updated_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_notes_lead_created_index" ON "lead_notes" ("lead_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_notes_workspace_lead_index" ON "lead_notes" ("workspace_id", "lead_id");
