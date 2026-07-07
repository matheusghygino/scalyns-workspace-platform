CREATE TABLE "analytics_datasets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"source_type" text DEFAULT 'internal' NOT NULL,
	"connector_key" text,
	"status" text DEFAULT 'available' NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_system" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "analytics_dimensions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_key" text NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"data_type" text DEFAULT 'text' NOT NULL,
	"is_filterable" boolean DEFAULT true NOT NULL,
	"is_groupable" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "analytics_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_key" text NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"value_type" text DEFAULT 'number' NOT NULL,
	"aggregation" text DEFAULT 'count' NOT NULL,
	"default_format" text DEFAULT 'number' NOT NULL,
	"is_system" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "analytics_query_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid,
	"dataset_key" text NOT NULL,
	"metrics" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"dimensions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"duration_ms" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dashboards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_by_membership_id" uuid,
	"updated_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dashboard_widgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"dashboard_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"metric_key" text NOT NULL,
	"dataset_key" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" jsonb DEFAULT '{"order":0}'::jsonb NOT NULL,
	"size" jsonb DEFAULT '{"cols":3,"rows":1}'::jsonb NOT NULL,
	"created_by_membership_id" uuid,
	"updated_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_updated_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("updated_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "dashboard_widgets" ADD CONSTRAINT "dashboard_widgets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "dashboard_widgets" ADD CONSTRAINT "dashboard_widgets_dashboard_id_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."dashboards"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "dashboard_widgets" ADD CONSTRAINT "dashboard_widgets_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "dashboard_widgets" ADD CONSTRAINT "dashboard_widgets_updated_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("updated_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_datasets_key_unique" ON "analytics_datasets" USING btree ("key");
--> statement-breakpoint
CREATE INDEX "analytics_datasets_source_type_index" ON "analytics_datasets" USING btree ("source_type","status");
--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_dimensions_dataset_key_unique" ON "analytics_dimensions" USING btree ("dataset_key","key");
--> statement-breakpoint
CREATE INDEX "analytics_dimensions_dataset_index" ON "analytics_dimensions" USING btree ("dataset_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_metrics_dataset_key_unique" ON "analytics_metrics" USING btree ("dataset_key","key");
--> statement-breakpoint
CREATE INDEX "analytics_metrics_dataset_index" ON "analytics_metrics" USING btree ("dataset_key","is_active");
--> statement-breakpoint
CREATE INDEX "analytics_query_logs_workspace_dataset_index" ON "analytics_query_logs" USING btree ("workspace_id","dataset_key","created_at");
--> statement-breakpoint
CREATE INDEX "dashboard_widgets_dashboard_index" ON "dashboard_widgets" USING btree ("workspace_id","dashboard_id","archived_at");
--> statement-breakpoint
CREATE INDEX "dashboard_widgets_dataset_metric_index" ON "dashboard_widgets" USING btree ("dataset_key","metric_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "dashboards_workspace_default_unique" ON "dashboards" USING btree ("workspace_id") WHERE "dashboards"."is_default" = true and "dashboards"."archived_at" is null;
--> statement-breakpoint
CREATE INDEX "dashboards_workspace_archived_index" ON "dashboards" USING btree ("workspace_id","archived_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "dashboards_workspace_slug_unique" ON "dashboards" USING btree ("workspace_id","slug");
