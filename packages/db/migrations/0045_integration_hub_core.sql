ALTER TABLE connector_configs ADD COLUMN paused_at timestamptz;
ALTER TABLE connector_configs ADD COLUMN disconnected_at timestamptz;
ALTER TABLE connector_configs ADD COLUMN version integer NOT NULL DEFAULT 1;
ALTER TABLE connector_configs ADD COLUMN last_tested_at timestamptz;
ALTER TABLE connector_configs ADD COLUMN last_test_error text;
ALTER TABLE connector_configs ADD COLUMN credential_test_required boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX connector_configs_id_workspace_unique ON connector_configs(id, workspace_id);
--> statement-breakpoint
CREATE TABLE integration_app_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connector_config_id uuid NOT NULL REFERENCES connector_configs(id) ON DELETE CASCADE,
  app_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(capabilities) = 'array'),
  updated_by_membership_id uuid REFERENCES workspace_memberships(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_app_grants_workspace_connection_fk FOREIGN KEY(connector_config_id, workspace_id) REFERENCES connector_configs(id, workspace_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX integration_app_grants_connection_app_unique ON integration_app_grants(connector_config_id, app_key);
CREATE INDEX integration_app_grants_workspace_app_index ON integration_app_grants(workspace_id, app_key);
--> statement-breakpoint
-- Preserve only the existing CRM consumer. No ERP/AI grant or automation is activated.
INSERT INTO integration_app_grants(workspace_id, connector_config_id, app_key, enabled, capabilities)
SELECT workspace_id, id, 'crm', true,
  CASE connector_key
    WHEN 'quo' THEN '["communications.read","communications.sync","sms.send"]'::jsonb
    WHEN 'jobber' THEN '["jobber.read","jobber.sync","jobber.project"]'::jsonb
    WHEN 'slack' THEN '["slack.receive","slack.notify"]'::jsonb
    WHEN 'google_ads' THEN '["ads.read"]'::jsonb
    WHEN 'google_calendar' THEN '["calendar.sync"]'::jsonb
    WHEN 'google_analytics' THEN '["analytics.read"]'::jsonb
    ELSE '[]'::jsonb
  END
FROM connector_configs;
--> statement-breakpoint
CREATE TABLE integration_oauth_states (
  state_hash text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connector_config_id uuid NOT NULL REFERENCES connector_configs(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  provider text NOT NULL,
  connection_version integer NOT NULL,
  return_app text NOT NULL DEFAULT 'crm',
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_oauth_states_workspace_connection_fk FOREIGN KEY(connector_config_id, workspace_id) REFERENCES connector_configs(id, workspace_id) ON DELETE CASCADE
);
CREATE INDEX integration_oauth_states_expires_index ON integration_oauth_states(expires_at);
--> statement-breakpoint
INSERT INTO permissions(key, description) VALUES
 ('integrations.read.workspace', 'Read integration administration'),
 ('integrations.manage.workspace', 'Manage workspace integrations and app grants')
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions(role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.is_system = true AND r.key IN ('owner', 'admin')
  AND p.key IN ('integrations.read.workspace', 'integrations.manage.workspace')
ON CONFLICT DO NOTHING;
