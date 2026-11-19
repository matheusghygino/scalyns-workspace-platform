CREATE TABLE "marketing_sequences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "status" text DEFAULT 'draft' NOT NULL,
  "email_account_id" uuid,
  "timezone" text DEFAULT 'UTC' NOT NULL,
  "send_hour" integer DEFAULT 9 NOT NULL,
  "send_minute" integer DEFAULT 0 NOT NULL,
  "eligibility_pipeline_id" uuid,
  "eligibility_stage_id" uuid,
  "entry_wait_days" integer DEFAULT 60 NOT NULL,
  "ramp_up_days" integer DEFAULT 7 NOT NULL,
  "initial_daily_limit" integer DEFAULT 20 NOT NULL,
  "daily_limit" integer DEFAULT 50 NOT NULL,
  "operation_started_at" timestamptz,
  "landing_url" text,
  "created_by_membership_id" uuid,
  "version" integer DEFAULT 1 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "archived_at" timestamptz
);
--> statement-breakpoint
ALTER TABLE "marketing_sequences" ADD CONSTRAINT "marketing_sequences_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_sequences" ADD CONSTRAINT "marketing_sequences_email_account_id_email_accounts_id_fk" FOREIGN KEY ("email_account_id") REFERENCES "email_accounts"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "marketing_sequences" ADD CONSTRAINT "marketing_sequences_eligibility_pipeline_id_pipelines_id_fk" FOREIGN KEY ("eligibility_pipeline_id") REFERENCES "pipelines"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "marketing_sequences" ADD CONSTRAINT "marketing_sequences_eligibility_stage_id_pipeline_stages_id_fk" FOREIGN KEY ("eligibility_stage_id") REFERENCES "pipeline_stages"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "marketing_sequences" ADD CONSTRAINT "marketing_sequences_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "workspace_memberships"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX "marketing_sequences_workspace_status_index" ON "marketing_sequences" ("workspace_id","status","archived_at");
--> statement-breakpoint
CREATE TABLE "marketing_sequence_steps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "sequence_id" uuid NOT NULL,
  "step_no" integer NOT NULL,
  "day_offset" integer NOT NULL,
  "template_id" uuid NOT NULL,
  "utm_campaign" text,
  "utm_content" text,
  "enabled" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_sequence_steps" ADD CONSTRAINT "marketing_sequence_steps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_sequence_steps" ADD CONSTRAINT "marketing_sequence_steps_sequence_id_marketing_sequences_id_fk" FOREIGN KEY ("sequence_id") REFERENCES "marketing_sequences"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_sequence_steps" ADD CONSTRAINT "marketing_sequence_steps_template_id_email_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "email_templates"("id") ON DELETE restrict;
--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_sequence_steps_sequence_step_unique" ON "marketing_sequence_steps" ("sequence_id","step_no");
--> statement-breakpoint
CREATE INDEX "marketing_sequence_steps_sequence_index" ON "marketing_sequence_steps" ("workspace_id","sequence_id","step_no");
--> statement-breakpoint
CREATE TABLE "marketing_enrollments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "sequence_id" uuid NOT NULL,
  "lead_id" uuid NOT NULL,
  "contact_id" uuid NOT NULL,
  "origin_opportunity_id" uuid,
  "entered_at" timestamptz DEFAULT now() NOT NULL,
  "eligible_at" timestamptz NOT NULL,
  "state" text DEFAULT 'active' NOT NULL,
  "exit_reason" text,
  "cycle_key" text NOT NULL,
  "idempotency_key" uuid,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_enrollments" ADD CONSTRAINT "marketing_enrollments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_enrollments" ADD CONSTRAINT "marketing_enrollments_sequence_id_marketing_sequences_id_fk" FOREIGN KEY ("sequence_id") REFERENCES "marketing_sequences"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_enrollments" ADD CONSTRAINT "marketing_enrollments_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_enrollments" ADD CONSTRAINT "marketing_enrollments_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE cascade;
--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_enrollments_active_unique" ON "marketing_enrollments" ("workspace_id","sequence_id","contact_id","cycle_key") WHERE "state" = 'active';
--> statement-breakpoint
CREATE INDEX "marketing_enrollments_sequence_state_index" ON "marketing_enrollments" ("workspace_id","sequence_id","state","eligible_at");
--> statement-breakpoint
CREATE INDEX "marketing_enrollments_lead_index" ON "marketing_enrollments" ("workspace_id","lead_id");
--> statement-breakpoint
CREATE TABLE "marketing_sequence_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "step_id" uuid NOT NULL,
  "step_no" integer NOT NULL,
  "scheduled_at" timestamptz NOT NULL,
  "status" text DEFAULT 'scheduled' NOT NULL,
  "lease_token" uuid,
  "lease_until" timestamptz,
  "attempt" integer DEFAULT 0 NOT NULL,
  "effect_started" boolean DEFAULT false NOT NULL,
  "template_snapshot" jsonb NOT NULL,
  "unsubscribe_token" text NOT NULL,
  "provider_message_id" text,
  "message_id" uuid,
  "sent_at" timestamptz,
  "delivered_at" timestamptz,
  "bounced_at" timestamptz,
  "complained_at" timestamptz,
  "opened_at" timestamptz,
  "clicked_at" timestamptz,
  "replied_at" timestamptz,
  "error_code" text,
  "error_message" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_sequence_deliveries" ADD CONSTRAINT "marketing_sequence_deliveries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_sequence_deliveries" ADD CONSTRAINT "marketing_sequence_deliveries_enrollment_id_marketing_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "marketing_enrollments"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_sequence_deliveries" ADD CONSTRAINT "marketing_sequence_deliveries_step_id_marketing_sequence_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "marketing_sequence_steps"("id") ON DELETE restrict;
--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_sequence_deliveries_enrollment_step_unique" ON "marketing_sequence_deliveries" ("enrollment_id","step_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_sequence_deliveries_unsubscribe_unique" ON "marketing_sequence_deliveries" ("unsubscribe_token");
--> statement-breakpoint
CREATE INDEX "marketing_sequence_deliveries_due_index" ON "marketing_sequence_deliveries" ("workspace_id","status","scheduled_at");
--> statement-breakpoint
CREATE INDEX "marketing_sequence_deliveries_provider_message_index" ON "marketing_sequence_deliveries" ("workspace_id","provider_message_id");
--> statement-breakpoint
CREATE TABLE "marketing_send_budgets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "channel" text DEFAULT 'email' NOT NULL,
  "day" text NOT NULL,
  "timezone" text DEFAULT 'UTC' NOT NULL,
  "limit" integer NOT NULL,
  "used" integer DEFAULT 0 NOT NULL,
  "reserved" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_send_budgets" ADD CONSTRAINT "marketing_send_budgets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_send_budgets_workspace_day_unique" ON "marketing_send_budgets" ("workspace_id","channel","day","timezone");
--> statement-breakpoint
CREATE TABLE "marketing_suppressions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "channel" text DEFAULT 'email' NOT NULL,
  "address" text NOT NULL,
  "reason" text NOT NULL,
  "source" text,
  "created_by_membership_id" uuid,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_suppressions" ADD CONSTRAINT "marketing_suppressions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_suppressions" ADD CONSTRAINT "marketing_suppressions_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "workspace_memberships"("id") ON DELETE set null;
--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_suppressions_workspace_channel_address_unique" ON "marketing_suppressions" ("workspace_id","channel","address");
--> statement-breakpoint
CREATE TABLE "marketing_sequence_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "enrollment_id" uuid,
  "delivery_id" uuid,
  "type" text NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "occurred_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketing_sequence_events" ADD CONSTRAINT "marketing_sequence_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_sequence_events" ADD CONSTRAINT "marketing_sequence_events_enrollment_id_marketing_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "marketing_enrollments"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketing_sequence_events" ADD CONSTRAINT "marketing_sequence_events_delivery_id_marketing_sequence_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "marketing_sequence_deliveries"("id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "marketing_sequence_events_workspace_time_index" ON "marketing_sequence_events" ("workspace_id","occurred_at");
--> statement-breakpoint
CREATE INDEX "marketing_sequence_events_enrollment_index" ON "marketing_sequence_events" ("enrollment_id","occurred_at");
