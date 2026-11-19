CREATE TABLE IF NOT EXISTS "communication_identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connector_config_id" uuid,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"display_name" text,
	"first_name" text,
	"last_name" text,
	"phone" text,
	"email" text,
	"avatar_url" text,
	"source" text,
	"contact_id" uuid,
	"organization_id" uuid,
	"lead_id" uuid,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "communication_conversation_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"identity_id" uuid,
	"provider" text NOT NULL,
	"external_id" text,
	"role" text DEFAULT 'participant' NOT NULL,
	"display_name" text,
	"address" text,
	"address_type" text,
	"contact_id" uuid,
	"organization_id" uuid,
	"lead_id" uuid,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_identities" ADD CONSTRAINT "communication_identities_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_identities" ADD CONSTRAINT "communication_identities_connector_config_id_connector_configs_id_fk" FOREIGN KEY ("connector_config_id") REFERENCES "public"."connector_configs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_identities" ADD CONSTRAINT "communication_identities_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_identities" ADD CONSTRAINT "communication_identities_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_identities" ADD CONSTRAINT "communication_identities_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversation_participants" ADD CONSTRAINT "communication_conversation_participants_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversation_participants" ADD CONSTRAINT "communication_conversation_participants_conversation_id_communication_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."communication_conversations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversation_participants" ADD CONSTRAINT "communication_conversation_participants_identity_id_communication_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."communication_identities"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversation_participants" ADD CONSTRAINT "communication_conversation_participants_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversation_participants" ADD CONSTRAINT "communication_conversation_participants_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "communication_conversation_participants" ADD CONSTRAINT "communication_conversation_participants_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "communication_identities_provider_external_unique" ON "communication_identities" ("workspace_id", "provider", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_identities_phone_index" ON "communication_identities" ("workspace_id", "phone");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_identities_contact_index" ON "communication_identities" ("contact_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "communication_conversation_participants_conversation_address_unique" ON "communication_conversation_participants" ("conversation_id", "provider", "address");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_conversation_participants_conversation_index" ON "communication_conversation_participants" ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_conversation_participants_identity_index" ON "communication_conversation_participants" ("identity_id");
