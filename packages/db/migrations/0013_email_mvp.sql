CREATE TABLE IF NOT EXISTS "email_accounts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "owner_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "type" text NOT NULL,
  "provider" text DEFAULT 'smtp_imap' NOT NULL,
  "email" text NOT NULL,
  "display_name" text,
  "reply_to" text,
  "status" text DEFAULT 'disconnected' NOT NULL,
  "smtp_host" text,
  "smtp_port" integer,
  "smtp_secure" boolean DEFAULT true NOT NULL,
  "smtp_username" text,
  "smtp_password" text,
  "imap_host" text,
  "imap_port" integer,
  "imap_secure" boolean DEFAULT true NOT NULL,
  "imap_username" text,
  "imap_password" text,
  "last_sync_at" timestamp with time zone,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS "email_threads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "email_account_id" uuid REFERENCES "email_accounts"("id") ON DELETE set null,
  "subject" text,
  "normalized_subject" text,
  "participants" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "organization_id" uuid REFERENCES "organizations"("id") ON DELETE set null,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE set null,
  "last_message_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "email_account_id" uuid REFERENCES "email_accounts"("id") ON DELETE set null,
  "thread_id" uuid REFERENCES "email_threads"("id") ON DELETE set null,
  "direction" text NOT NULL,
  "status" text NOT NULL,
  "provider_message_id" text,
  "message_id_header" text,
  "in_reply_to" text,
  "references" text,
  "from_email" text NOT NULL,
  "from_name" text,
  "to_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "cc_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "bcc_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "subject" text,
  "text_body" text,
  "html_body" text,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "organization_id" uuid REFERENCES "organizations"("id") ON DELETE set null,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE set null,
  "sent_at" timestamp with time zone,
  "received_at" timestamp with time zone,
  "opened_at" timestamp with time zone,
  "clicked_at" timestamp with time zone,
  "failed_at" timestamp with time zone,
  "error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "subject" text NOT NULL,
  "text_body" text,
  "html_body" text,
  "variables" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS "email_campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "email_account_id" uuid REFERENCES "email_accounts"("id") ON DELETE set null,
  "template_id" uuid REFERENCES "email_templates"("id") ON DELETE set null,
  "name" text NOT NULL,
  "subject" text NOT NULL,
  "segment_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL,
  "scheduled_at" timestamp with time zone,
  "started_at" timestamp with time zone,
  "completed_at" timestamp with time zone,
  "resend_unopened_after_hours" integer,
  "created_by_membership_id" uuid REFERENCES "workspace_memberships"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS "email_campaign_recipients" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "campaign_id" uuid NOT NULL REFERENCES "email_campaigns"("id") ON DELETE cascade,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE set null,
  "email" text NOT NULL,
  "name" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "sent_at" timestamp with time zone,
  "opened_at" timestamp with time zone,
  "clicked_at" timestamp with time zone,
  "failed_at" timestamp with time zone,
  "error" text,
  "resend_of_recipient_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "event_type" text NOT NULL,
  "email_account_id" uuid REFERENCES "email_accounts"("id") ON DELETE set null,
  "message_id" uuid REFERENCES "email_messages"("id") ON DELETE set null,
  "campaign_id" uuid REFERENCES "email_campaigns"("id") ON DELETE set null,
  "campaign_recipient_id" uuid REFERENCES "email_campaign_recipients"("id") ON DELETE set null,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "lead_id" uuid REFERENCES "leads"("id") ON DELETE set null,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_delivery_jobs" (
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

CREATE TABLE IF NOT EXISTS "contact_email_preferences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE set null,
  "email" text NOT NULL,
  "marketing_opt_out" boolean DEFAULT false NOT NULL,
  "opted_out_at" timestamp with time zone,
  "source" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "email_accounts_workspace_type_index" ON "email_accounts" ("workspace_id", "type", "archived_at");
CREATE INDEX IF NOT EXISTS "email_accounts_owner_index" ON "email_accounts" ("owner_membership_id");
CREATE INDEX IF NOT EXISTS "email_threads_workspace_last_message_index" ON "email_threads" ("workspace_id", "last_message_at");
CREATE INDEX IF NOT EXISTS "email_threads_account_index" ON "email_threads" ("email_account_id");
CREATE INDEX IF NOT EXISTS "email_threads_contact_index" ON "email_threads" ("contact_id");
CREATE INDEX IF NOT EXISTS "email_threads_lead_index" ON "email_threads" ("lead_id");
CREATE INDEX IF NOT EXISTS "email_messages_workspace_created_index" ON "email_messages" ("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "email_messages_thread_index" ON "email_messages" ("thread_id", "created_at");
CREATE INDEX IF NOT EXISTS "email_messages_account_index" ON "email_messages" ("email_account_id");
CREATE INDEX IF NOT EXISTS "email_messages_provider_message_index" ON "email_messages" ("workspace_id", "provider_message_id");
CREATE INDEX IF NOT EXISTS "email_templates_workspace_status_index" ON "email_templates" ("workspace_id", "status", "archived_at");
CREATE INDEX IF NOT EXISTS "email_campaigns_workspace_status_index" ON "email_campaigns" ("workspace_id", "status", "archived_at");
CREATE INDEX IF NOT EXISTS "email_campaign_recipients_campaign_status_index" ON "email_campaign_recipients" ("campaign_id", "status");
CREATE INDEX IF NOT EXISTS "email_campaign_recipients_workspace_email_index" ON "email_campaign_recipients" ("workspace_id", "email");
CREATE INDEX IF NOT EXISTS "email_events_workspace_event_index" ON "email_events" ("workspace_id", "event_type", "created_at");
CREATE INDEX IF NOT EXISTS "email_delivery_jobs_runnable_index" ON "email_delivery_jobs" ("status", "run_after");
CREATE INDEX IF NOT EXISTS "email_delivery_jobs_workspace_index" ON "email_delivery_jobs" ("workspace_id", "status");
CREATE INDEX IF NOT EXISTS "contact_email_preferences_workspace_email_index" ON "contact_email_preferences" ("workspace_id", "email");
CREATE INDEX IF NOT EXISTS "contact_email_preferences_contact_index" ON "contact_email_preferences" ("contact_id");
