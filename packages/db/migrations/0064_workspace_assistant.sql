CREATE TABLE workspace_oauth_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider_grant_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  client_id text NOT NULL, client_name text NOT NULL, scopes jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
);
CREATE INDEX workspace_oauth_grants_actor_idx ON workspace_oauth_grants(user_id, workspace_id);
CREATE TABLE oauth_artifacts (
  model text NOT NULL, id_hash text NOT NULL, payload_encrypted text NOT NULL, grant_id text, uid_hash text,
  expires_at timestamptz NOT NULL, consumed_at timestamptz, PRIMARY KEY(model, id_hash)
);
CREATE INDEX oauth_artifacts_grant_idx ON oauth_artifacts(grant_id);
CREATE INDEX oauth_artifacts_expiry_idx ON oauth_artifacts(expires_at);
CREATE INDEX oauth_artifacts_uid_idx ON oauth_artifacts(model, uid_hash);
CREATE TABLE assistant_access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), grant_id uuid REFERENCES workspace_oauth_grants(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL, tool text NOT NULL, tool_version text NOT NULL DEFAULT '0.1', correlation_id text NOT NULL,
  decision text NOT NULL, outcome text NOT NULL, record_count integer NOT NULL DEFAULT 0, elapsed_ms integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assistant_access_events_grant_time_idx ON assistant_access_events(grant_id, created_at);
CREATE TABLE assistant_rate_buckets (key text PRIMARY KEY, window_at timestamptz NOT NULL, count integer NOT NULL);
CREATE TABLE assistant_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, membership_id uuid NOT NULL, title text NOT NULL,
  authorization_fingerprint text NOT NULL, lease_token uuid, lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assistant_conversations_actor_idx ON assistant_conversations(workspace_id, user_id, updated_at);
CREATE TABLE assistant_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK(role IN ('user','assistant')), text text NOT NULL, sources jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assistant_messages_conversation_idx ON assistant_messages(conversation_id, created_at);
CREATE TABLE assistant_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL, user_id uuid NOT NULL, model text NOT NULL, provider text NOT NULL, day text NOT NULL,
  state text NOT NULL DEFAULT 'reserved', reserved_tokens integer NOT NULL, total_tokens integer, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assistant_usage_budget_idx ON assistant_usage(connection_id, day);
CREATE TABLE assistant_turns (
  id uuid PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, workspace_id uuid NOT NULL, input_hash text NOT NULL, state text NOT NULL DEFAULT 'running', message_id uuid, created_at timestamptz NOT NULL DEFAULT now()
);
