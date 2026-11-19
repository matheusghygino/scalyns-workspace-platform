CREATE TABLE assistant_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  conversation_id uuid REFERENCES assistant_conversations(id) ON DELETE CASCADE,
  message_id uuid REFERENCES assistant_messages(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'internal',
  tool text NOT NULL,
  app text NOT NULL CHECK(app IN ('crm', 'erp')),
  preview jsonb NOT NULL,
  input jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','applying','applied','discarded','failed','expired')),
  version integer NOT NULL DEFAULT 1,
  result jsonb,
  resource_id text,
  resource_type text,
  error_code text,
  expires_at timestamptz NOT NULL,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assistant_actions_actor_idx ON assistant_actions(workspace_id, membership_id, created_at);
CREATE INDEX assistant_actions_conversation_idx ON assistant_actions(conversation_id, created_at);
CREATE INDEX assistant_actions_message_idx ON assistant_actions(message_id);
