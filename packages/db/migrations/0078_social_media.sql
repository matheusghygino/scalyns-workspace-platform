CREATE TABLE "social_account_discoveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_user_id" text NOT NULL,
	"label" text NOT NULL,
	"access_token_encrypted" text NOT NULL,
	"refresh_token_encrypted" text,
	"token_expires_at" timestamp with time zone,
	"scopes" text,
	"accounts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by_membership_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"social_client_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"external_account_id" text NOT NULL,
	"username" text,
	"display_name" text,
	"avatar_url" text,
	"account_type" text,
	"access_token_encrypted" text,
	"token_expires_at" timestamp with time zone,
	"status" text DEFAULT 'connected' NOT NULL,
	"capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_engagement_at" timestamp with time zone,
	"last_error" text,
	"connected_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint

CREATE TABLE "social_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"organization_id" uuid,
	"name" text NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"color" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint

CREATE TABLE "social_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_user_id" text NOT NULL,
	"label" text NOT NULL,
	"access_token_encrypted" text NOT NULL,
	"refresh_token_encrypted" text,
	"token_expires_at" timestamp with time zone,
	"scopes" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"last_refreshed_at" timestamp with time zone,
	"last_error" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"connected_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint

CREATE TABLE "social_engagement_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"social_client_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"post_target_id" uuid,
	"platform" text NOT NULL,
	"type" text NOT NULL,
	"external_id" text NOT NULL,
	"external_parent_id" text,
	"external_post_id" text,
	"permalink" text,
	"author_external_id" text,
	"author_name" text,
	"author_avatar_url" text,
	"body" text,
	"rating" integer,
	"status" text DEFAULT 'unread' NOT NULL,
	"assigned_to_membership_id" uuid,
	"contact_id" uuid,
	"lead_id" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"replied_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_engagement_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"body" text NOT NULL,
	"external_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"sent_by_membership_id" uuid,
	"sent_at" timestamp with time zone,
	"error_code" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"request_key" text NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 8 NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"account_id" uuid,
	"post_id" uuid,
	"target_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_error_code" text,
	"correlation_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"storage_provider" text NOT NULL,
	"storage_key" text NOT NULL,
	"public_url" text,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"checksum_sha256" text NOT NULL,
	"width" integer,
	"height" integer,
	"duration_seconds" integer,
	"status" text DEFAULT 'ready' NOT NULL,
	"uploaded_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint

CREATE TABLE "social_oauth_states" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"code_verifier_encrypted" text,
	"return_url" text,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_post_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"role" text DEFAULT 'image' NOT NULL,
	"alt_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_post_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"format" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"external_post_id" text,
	"permalink" text,
	"published_at" timestamp with time zone,
	"error_code" text,
	"error_message" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"provider_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"social_client_id" uuid NOT NULL,
	"created_by_membership_id" uuid,
	"title" text,
	"body" text,
	"first_comment" text,
	"link_url" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"approved_by_membership_id" uuid,
	"approved_at" timestamp with time zone,
	"rejected_by_membership_id" uuid,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"published_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint

CREATE TABLE "social_sync_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"cursor" text,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

CREATE TABLE "social_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid,
	"provider" text NOT NULL,
	"object_type" text,
	"dedupe_key" text NOT NULL,
	"signature_verified" boolean DEFAULT false NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint

CREATE INDEX "social_account_discoveries_workspace_created_index" ON "social_account_discoveries" USING btree ("workspace_id","created_at");
--> statement-breakpoint

CREATE INDEX "social_account_discoveries_expiry_index" ON "social_account_discoveries" USING btree ("expires_at");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_accounts_platform_external_unique" ON "social_accounts" USING btree ("workspace_id","platform","external_account_id");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_accounts_id_workspace_unique" ON "social_accounts" USING btree ("id","workspace_id");
--> statement-breakpoint

CREATE INDEX "social_accounts_workspace_client_index" ON "social_accounts" USING btree ("workspace_id","social_client_id","platform","archived_at");
--> statement-breakpoint

CREATE INDEX "social_accounts_connection_index" ON "social_accounts" USING btree ("connection_id");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_clients_id_workspace_unique" ON "social_clients" USING btree ("id","workspace_id");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_clients_workspace_organization_unique" ON "social_clients" USING btree ("workspace_id","organization_id") WHERE "social_clients"."organization_id" is not null;
--> statement-breakpoint

CREATE INDEX "social_clients_workspace_status_index" ON "social_clients" USING btree ("workspace_id","status","archived_at");
--> statement-breakpoint

CREATE INDEX "social_clients_workspace_name_index" ON "social_clients" USING btree ("workspace_id","name");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_connections_provider_user_unique" ON "social_connections" USING btree ("workspace_id","provider","external_user_id");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_connections_id_workspace_unique" ON "social_connections" USING btree ("id","workspace_id");
--> statement-breakpoint

CREATE INDEX "social_connections_workspace_status_index" ON "social_connections" USING btree ("workspace_id","status","archived_at");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_engagement_platform_external_unique" ON "social_engagement_items" USING btree ("workspace_id","platform","external_id");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_engagement_items_id_workspace_unique" ON "social_engagement_items" USING btree ("id","workspace_id");
--> statement-breakpoint

CREATE INDEX "social_engagement_workspace_status_received_index" ON "social_engagement_items" USING btree ("workspace_id","status","received_at");
--> statement-breakpoint

CREATE INDEX "social_engagement_workspace_account_received_index" ON "social_engagement_items" USING btree ("workspace_id","account_id","received_at");
--> statement-breakpoint

CREATE INDEX "social_engagement_workspace_client_type_index" ON "social_engagement_items" USING btree ("workspace_id","social_client_id","type","status");
--> statement-breakpoint

CREATE INDEX "social_engagement_replies_item_created_index" ON "social_engagement_replies" USING btree ("item_id","created_at");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_jobs_workspace_request_unique" ON "social_jobs" USING btree ("workspace_id","request_key");
--> statement-breakpoint

CREATE INDEX "social_jobs_state_run_after_lease_index" ON "social_jobs" USING btree ("state","run_after","lease_until");
--> statement-breakpoint

CREATE INDEX "social_jobs_workspace_created_index" ON "social_jobs" USING btree ("workspace_id","created_at");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_media_assets_storage_key_unique" ON "social_media_assets" USING btree ("storage_key");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_media_assets_id_workspace_unique" ON "social_media_assets" USING btree ("id","workspace_id");
--> statement-breakpoint

CREATE INDEX "social_media_assets_workspace_created_index" ON "social_media_assets" USING btree ("workspace_id","created_at") WHERE "social_media_assets"."archived_at" is null;
--> statement-breakpoint

CREATE INDEX "social_oauth_states_expiry_index" ON "social_oauth_states" USING btree ("expires_at");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_post_media_post_position_unique" ON "social_post_media" USING btree ("post_id","position");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_post_targets_post_account_unique" ON "social_post_targets" USING btree ("post_id","account_id");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_post_targets_id_workspace_unique" ON "social_post_targets" USING btree ("id","workspace_id");
--> statement-breakpoint

CREATE INDEX "social_post_targets_workspace_status_schedule_index" ON "social_post_targets" USING btree ("workspace_id","status","scheduled_at");
--> statement-breakpoint

CREATE INDEX "social_post_targets_workspace_account_created_index" ON "social_post_targets" USING btree ("workspace_id","account_id","created_at");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_posts_id_workspace_unique" ON "social_posts" USING btree ("id","workspace_id");
--> statement-breakpoint

CREATE INDEX "social_posts_workspace_schedule_index" ON "social_posts" USING btree ("workspace_id","status","scheduled_at");
--> statement-breakpoint

CREATE INDEX "social_posts_workspace_client_created_index" ON "social_posts" USING btree ("workspace_id","social_client_id","created_at");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_sync_states_account_kind_unique" ON "social_sync_states" USING btree ("account_id","kind");
--> statement-breakpoint

CREATE UNIQUE INDEX "social_webhook_events_provider_dedupe_unique" ON "social_webhook_events" USING btree ("provider","dedupe_key");
--> statement-breakpoint

CREATE INDEX "social_webhook_events_status_received_index" ON "social_webhook_events" USING btree ("status","received_at");
--> statement-breakpoint

CREATE INDEX "social_webhook_events_workspace_received_index" ON "social_webhook_events" USING btree ("workspace_id","received_at");
--> statement-breakpoint

ALTER TABLE "social_account_discoveries" ADD CONSTRAINT "social_account_discoveries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_account_discoveries" ADD CONSTRAINT "social_account_discoveries_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_connected_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("connected_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_workspace_connection_fk" FOREIGN KEY ("connection_id","workspace_id") REFERENCES "public"."social_connections"("id","workspace_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_workspace_client_fk" FOREIGN KEY ("social_client_id","workspace_id") REFERENCES "public"."social_clients"("id","workspace_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_clients" ADD CONSTRAINT "social_clients_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_clients" ADD CONSTRAINT "social_clients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_clients" ADD CONSTRAINT "social_clients_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_connections" ADD CONSTRAINT "social_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_connections" ADD CONSTRAINT "social_connections_connected_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("connected_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_items" ADD CONSTRAINT "social_engagement_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_items" ADD CONSTRAINT "social_engagement_items_post_target_id_social_post_targets_id_fk" FOREIGN KEY ("post_target_id") REFERENCES "public"."social_post_targets"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_items" ADD CONSTRAINT "social_engagement_items_assigned_to_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("assigned_to_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_items" ADD CONSTRAINT "social_engagement_items_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_items" ADD CONSTRAINT "social_engagement_items_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_items" ADD CONSTRAINT "social_engagement_workspace_client_fk" FOREIGN KEY ("social_client_id","workspace_id") REFERENCES "public"."social_clients"("id","workspace_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_items" ADD CONSTRAINT "social_engagement_workspace_account_fk" FOREIGN KEY ("account_id","workspace_id") REFERENCES "public"."social_accounts"("id","workspace_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_replies" ADD CONSTRAINT "social_engagement_replies_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_replies" ADD CONSTRAINT "social_engagement_replies_sent_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("sent_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_engagement_replies" ADD CONSTRAINT "social_engagement_replies_workspace_item_fk" FOREIGN KEY ("item_id","workspace_id") REFERENCES "public"."social_engagement_items"("id","workspace_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_jobs" ADD CONSTRAINT "social_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_media_assets" ADD CONSTRAINT "social_media_assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_media_assets" ADD CONSTRAINT "social_media_assets_uploaded_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("uploaded_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_oauth_states" ADD CONSTRAINT "social_oauth_states_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_oauth_states" ADD CONSTRAINT "social_oauth_states_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_oauth_states" ADD CONSTRAINT "social_oauth_states_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_post_media" ADD CONSTRAINT "social_post_media_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_post_media" ADD CONSTRAINT "social_post_media_workspace_post_fk" FOREIGN KEY ("post_id","workspace_id") REFERENCES "public"."social_posts"("id","workspace_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_post_media" ADD CONSTRAINT "social_post_media_workspace_asset_fk" FOREIGN KEY ("asset_id","workspace_id") REFERENCES "public"."social_media_assets"("id","workspace_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_workspace_post_fk" FOREIGN KEY ("post_id","workspace_id") REFERENCES "public"."social_posts"("id","workspace_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_workspace_account_fk" FOREIGN KEY ("account_id","workspace_id") REFERENCES "public"."social_accounts"("id","workspace_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_approved_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("approved_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_rejected_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("rejected_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_workspace_client_fk" FOREIGN KEY ("social_client_id","workspace_id") REFERENCES "public"."social_clients"("id","workspace_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_sync_states" ADD CONSTRAINT "social_sync_states_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_sync_states" ADD CONSTRAINT "social_sync_states_workspace_account_fk" FOREIGN KEY ("account_id","workspace_id") REFERENCES "public"."social_accounts"("id","workspace_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "social_webhook_events" ADD CONSTRAINT "social_webhook_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
