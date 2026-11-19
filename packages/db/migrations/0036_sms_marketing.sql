CREATE TABLE IF NOT EXISTS "sms_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "body" text NOT NULL,
  "variables" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS "sms_campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "channel_id" uuid REFERENCES "communication_channels"("id") ON DELETE set null,
  "template_id" uuid REFERENCES "sms_templates"("id") ON DELETE set null,
  "name" text NOT NULL,
  "body" text NOT NULL,
  "segment_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL,
  "scheduled_at" timestamp with time zone,
  "started_at" timestamp with time zone,
  "completed_at" timestamp with time zone,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS "sms_campaign_recipients" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "campaign_id" uuid NOT NULL REFERENCES "sms_campaigns"("id") ON DELETE cascade,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE set null,
  "phone" text NOT NULL,
  "name" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "provider_message_id" text,
  "message_id" uuid,
  "sent_at" timestamp with time zone,
  "delivered_at" timestamp with time zone,
  "failed_at" timestamp with time zone,
  "error" text,
  "segment_count" integer DEFAULT 1 NOT NULL,
  "character_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "sms_delivery_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "type" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "run_after" timestamp with time zone DEFAULT now() NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 3 NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "contact_sms_preferences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "phone" text NOT NULL,
  "marketing_opt_out" boolean DEFAULT false NOT NULL,
  "opted_out_at" timestamp with time zone,
  "source" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "sms_templates_workspace_status_index" ON "sms_templates" ("workspace_id", "status", "archived_at");
CREATE INDEX IF NOT EXISTS "sms_campaigns_workspace_status_index" ON "sms_campaigns" ("workspace_id", "status", "archived_at");
CREATE INDEX IF NOT EXISTS "sms_campaign_recipients_campaign_status_index" ON "sms_campaign_recipients" ("campaign_id", "status");
CREATE INDEX IF NOT EXISTS "sms_campaign_recipients_workspace_phone_index" ON "sms_campaign_recipients" ("workspace_id", "phone");
CREATE INDEX IF NOT EXISTS "sms_campaign_recipients_provider_message_index" ON "sms_campaign_recipients" ("workspace_id", "provider_message_id");
CREATE INDEX IF NOT EXISTS "sms_delivery_jobs_runnable_index" ON "sms_delivery_jobs" ("status", "run_after");
CREATE INDEX IF NOT EXISTS "sms_delivery_jobs_workspace_index" ON "sms_delivery_jobs" ("workspace_id", "status");
CREATE INDEX IF NOT EXISTS "contact_sms_preferences_workspace_phone_index" ON "contact_sms_preferences" ("workspace_id", "phone");
CREATE INDEX IF NOT EXISTS "contact_sms_preferences_contact_index" ON "contact_sms_preferences" ("contact_id");
