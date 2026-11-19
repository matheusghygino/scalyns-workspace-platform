CREATE TABLE IF NOT EXISTS "communication_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid,
	"provider" text NOT NULL,
	"type" text NOT NULL,
	"label" text NOT NULL,
	"external_id" text,
	"address" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"capabilities" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_sync_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "communication_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"channel_id" uuid,
	"connector_config_id" uuid,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"title" text,
	"status" text DEFAULT 'open' NOT NULL,
	"participants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"contact_id" uuid,
	"organization_id" uuid,
	"lead_id" uuid,
	"assigned_to_membership_id" uuid,
	"unread_count" integer DEFAULT 0 NOT NULL,
	"last_activity_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "communication_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid,
	"channel_id" uuid,
	"connector_config_id" uuid,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"direction" text NOT NULL,
	"status" text NOT NULL,
	"from_address" text,
	"to_addresses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"body" text,
	"provider_user_id" text,
	"contact_id" uuid,
	"organization_id" uuid,
	"lead_id" uuid,
	"sent_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"error" text,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "communication_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid,
	"channel_id" uuid,
	"connector_config_id" uuid,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"direction" text NOT NULL,
	"status" text NOT NULL,
	"participants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"duration_seconds" integer,
	"provider_user_id" text,
	"contact_id" uuid,
	"organization_id" uuid,
	"lead_id" uuid,
	"started_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "communication_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid,
	"provider" text NOT NULL,
	"event_type" text NOT NULL,
	"external_id" text,
	"conversation_id" uuid,
	"message_id" uuid,
	"call_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_channels" ADD CONSTRAINT "communication_channels_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_channels" ADD CONSTRAINT "communication_channels_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversations" ADD CONSTRAINT "communication_conversations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversations" ADD CONSTRAINT "communication_conversations_channel_id_communication_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."communication_channels"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversations" ADD CONSTRAINT "communication_conversations_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversations" ADD CONSTRAINT "communication_conversations_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversations" ADD CONSTRAINT "communication_conversations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversations" ADD CONSTRAINT "communication_conversations_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversations" ADD CONSTRAINT "communication_conversations_assigned_to_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("assigned_to_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_messages" ADD CONSTRAINT "communication_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_messages" ADD CONSTRAINT "communication_messages_conversation_id_communication_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."communication_conversations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_messages" ADD CONSTRAINT "communication_messages_channel_id_communication_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."communication_channels"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_messages" ADD CONSTRAINT "communication_messages_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_calls" ADD CONSTRAINT "communication_calls_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_channels_workspace_provider_index" ON "communication_channels" ("workspace_id", "provider", "archived_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_channels_connector_external_index" ON "communication_channels" ("connector_config_id", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_conversations_workspace_last_activity_index" ON "communication_conversations" ("workspace_id", "last_activity_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_conversations_provider_external_index" ON "communication_conversations" ("workspace_id", "provider", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_messages_conversation_created_index" ON "communication_messages" ("conversation_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_messages_provider_external_index" ON "communication_messages" ("workspace_id", "provider", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_calls_workspace_created_index" ON "communication_calls" ("workspace_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_calls_provider_external_index" ON "communication_calls" ("workspace_id", "provider", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_events_workspace_event_index" ON "communication_events" ("workspace_id", "provider", "event_type", "created_at");
