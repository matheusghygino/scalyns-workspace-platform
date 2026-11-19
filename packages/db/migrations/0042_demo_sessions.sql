-- Self-service CRM demo sessions (time-limited throwaway workspaces).
CREATE TABLE IF NOT EXISTS "demo_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "token_hash" text NOT NULL,
  "visitor_name" text,
  "visitor_email" text,
  "workspace_id" uuid REFERENCES "workspaces" ("id") ON DELETE CASCADE,
  "user_id" uuid REFERENCES "users" ("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "token_expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "session_expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "demo_sessions_token_hash_unique" ON "demo_sessions" ("token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_sessions_session_expires_index" ON "demo_sessions" ("session_expires_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demo_sessions_workspace_index" ON "demo_sessions" ("workspace_id");
