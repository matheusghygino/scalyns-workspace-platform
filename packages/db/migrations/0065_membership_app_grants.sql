CREATE TABLE membership_app_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  app_key text NOT NULL,
  source text NOT NULL DEFAULT 'admin',
  granted_by_membership_id uuid REFERENCES workspace_memberships(id) ON DELETE SET NULL,
  invitation_id uuid REFERENCES invitations(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX membership_app_grants_membership_app_unique ON membership_app_grants(workspace_id, membership_id, app_key);
CREATE INDEX membership_app_grants_membership_index ON membership_app_grants(workspace_id, membership_id);

ALTER TABLE invitations ADD COLUMN IF NOT EXISTS app_keys jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS source_app text NOT NULL DEFAULT 'workspace';
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locale text;

-- Conservative backfill: only memberships that already had an effective app
-- permission in their role, with an enabled app and active tenant/identity.
INSERT INTO membership_app_grants (workspace_id, membership_id, app_key, source)
SELECT m.workspace_id, m.id, a.app_key, 'migration'
FROM workspace_memberships m
JOIN workspaces w ON w.id = m.workspace_id AND w.status = 'active' AND w.archived_at IS NULL
JOIN users u ON u.id = m.user_id AND u.status = 'active' AND u.archived_at IS NULL
JOIN workspace_apps a ON a.workspace_id = m.workspace_id AND a.status = 'enabled'
JOIN role_permissions rp ON rp.role_id = m.role_id
JOIN permissions p ON p.id = rp.permission_id AND p.key = 'app.access.' || a.app_key || '.workspace'
WHERE m.status = 'active' AND m.archived_at IS NULL
  AND a.app_key IN ('crm', 'erp')
ON CONFLICT DO NOTHING;
