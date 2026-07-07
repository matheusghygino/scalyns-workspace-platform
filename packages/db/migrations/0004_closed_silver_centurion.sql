CREATE TABLE "lead_contact_links" (
	"lead_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"role" text DEFAULT 'other' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_stage_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"from_stage_id" uuid,
	"to_stage_id" uuid,
	"from_status" text,
	"to_status" text,
	"moved_by_membership_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_tags" (
	"lead_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"tag" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"value_amount" numeric(14, 2),
	"value_currency" text DEFAULT 'BRL' NOT NULL,
	"source" text,
	"status" text DEFAULT 'open' NOT NULL,
	"lost_reason" text,
	"primary_contact_id" uuid,
	"organization_id" uuid,
	"owner_membership_id" uuid,
	"created_by_membership_id" uuid,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pipeline_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"color" text,
	"order" integer NOT NULL,
	"type" text DEFAULT 'open' NOT NULL,
	"is_protected" boolean DEFAULT false NOT NULL,
	"probability" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pipelines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"description" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "lead_contact_links" ADD CONSTRAINT "lead_contact_links_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_contact_links" ADD CONSTRAINT "lead_contact_links_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_stage_movements" ADD CONSTRAINT "lead_stage_movements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_stage_movements" ADD CONSTRAINT "lead_stage_movements_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_stage_movements" ADD CONSTRAINT "lead_stage_movements_from_stage_id_pipeline_stages_id_fk" FOREIGN KEY ("from_stage_id") REFERENCES "public"."pipeline_stages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_stage_movements" ADD CONSTRAINT "lead_stage_movements_to_stage_id_pipeline_stages_id_fk" FOREIGN KEY ("to_stage_id") REFERENCES "public"."pipeline_stages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_stage_movements" ADD CONSTRAINT "lead_stage_movements_moved_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("moved_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_tags" ADD CONSTRAINT "lead_tags_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_tags" ADD CONSTRAINT "lead_tags_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_pipeline_id_pipelines_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."pipelines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_stage_id_pipeline_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."pipeline_stages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_primary_contact_id_contacts_id_fk" FOREIGN KEY ("primary_contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("owner_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_stages" ADD CONSTRAINT "pipeline_stages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_stages" ADD CONSTRAINT "pipeline_stages_pipeline_id_pipelines_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."pipelines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipelines" ADD CONSTRAINT "pipelines_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipelines" ADD CONSTRAINT "pipelines_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_contact_links_contact_id_index" ON "lead_contact_links" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "lead_contact_links_lead_id_index" ON "lead_contact_links" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "lead_stage_movements_lead_id_index" ON "lead_stage_movements" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "lead_stage_movements_workspace_moved_at_index" ON "lead_stage_movements" USING btree ("workspace_id","moved_at");--> statement-breakpoint
CREATE INDEX "lead_tags_workspace_tag_index" ON "lead_tags" USING btree ("workspace_id","tag");--> statement-breakpoint
CREATE INDEX "leads_workspace_organization_index" ON "leads" USING btree ("workspace_id","organization_id");--> statement-breakpoint
CREATE INDEX "leads_workspace_owner_index" ON "leads" USING btree ("workspace_id","owner_membership_id");--> statement-breakpoint
CREATE INDEX "leads_workspace_pipeline_stage_archived_index" ON "leads" USING btree ("workspace_id","pipeline_id","stage_id","archived_at");--> statement-breakpoint
CREATE INDEX "leads_workspace_primary_contact_index" ON "leads" USING btree ("workspace_id","primary_contact_id");--> statement-breakpoint
CREATE INDEX "leads_workspace_status_index" ON "leads" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_stages_pipeline_id_key_unique" ON "pipeline_stages" USING btree ("pipeline_id","key");--> statement-breakpoint
CREATE INDEX "pipeline_stages_workspace_pipeline_archived_index" ON "pipeline_stages" USING btree ("workspace_id","pipeline_id","archived_at");--> statement-breakpoint
CREATE INDEX "pipelines_workspace_id_archived_at_index" ON "pipelines" USING btree ("workspace_id","archived_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pipelines_workspace_id_key_unique" ON "pipelines" USING btree ("workspace_id","key");