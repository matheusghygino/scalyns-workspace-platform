CREATE TABLE IF NOT EXISTS "work_request_categories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "color" text DEFAULT '#64748b' NOT NULL,
  "order" integer DEFAULT 0 NOT NULL,
  "is_default" boolean DEFAULT false NOT NULL,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_request_categories_workspace_name_unique" ON "work_request_categories" ("workspace_id", "name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_categories_workspace_archived_index" ON "work_request_categories" ("workspace_id", "archived_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_categories_workspace_order_index" ON "work_request_categories" ("workspace_id", "order");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "title" text NOT NULL,
  "description" text,
  "status" text DEFAULT 'new' NOT NULL,
  "priority" text DEFAULT 'normal' NOT NULL,
  "category_id" uuid REFERENCES "work_request_categories"("id") ON DELETE set null,
  "owner_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "updated_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "organization_id" uuid REFERENCES "organizations"("id") ON DELETE set null,
  "related_project_ref" text,
  "waiting_reason" text,
  "due_date" timestamp with time zone,
  "start_date" timestamp with time zone,
  "custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_category_index" ON "work_requests" ("workspace_id", "category_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_contact_index" ON "work_requests" ("workspace_id", "contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_created_index" ON "work_requests" ("workspace_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_due_index" ON "work_requests" ("workspace_id", "due_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_organization_index" ON "work_requests" ("workspace_id", "organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_owner_status_due_index" ON "work_requests" ("workspace_id", "owner_membership_id", "status", "due_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_priority_index" ON "work_requests" ("workspace_id", "priority");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_status_index" ON "work_requests" ("workspace_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_workspace_archived_index" ON "work_requests" ("workspace_id", "archived_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_request_checklist_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "work_request_id" uuid NOT NULL REFERENCES "work_requests"("id") ON DELETE cascade,
  "title" text NOT NULL,
  "order" integer DEFAULT 0 NOT NULL,
  "is_completed" boolean DEFAULT false NOT NULL,
  "completed_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_checklist_request_order_index" ON "work_request_checklist_items" ("work_request_id", "order");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_checklist_workspace_request_index" ON "work_request_checklist_items" ("workspace_id", "work_request_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_request_comments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "work_request_id" uuid NOT NULL REFERENCES "work_requests"("id") ON DELETE cascade,
  "body" text NOT NULL,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_comments_request_created_index" ON "work_request_comments" ("work_request_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_comments_workspace_request_index" ON "work_request_comments" ("workspace_id", "work_request_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_request_attachments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "work_request_id" uuid NOT NULL REFERENCES "work_requests"("id") ON DELETE cascade,
  "file_name" text NOT NULL,
  "file_url" text NOT NULL,
  "content_type" text,
  "size_bytes" integer,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_attachments_request_created_index" ON "work_request_attachments" ("work_request_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_attachments_workspace_request_index" ON "work_request_attachments" ("workspace_id", "work_request_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_request_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "work_request_id" uuid NOT NULL REFERENCES "work_requests"("id") ON DELETE cascade,
  "actor_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "action" text NOT NULL,
  "field" text,
  "from_value" text,
  "to_value" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_history_request_created_index" ON "work_request_history" ("work_request_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_request_history_workspace_created_index" ON "work_request_history" ("workspace_id", "created_at");
