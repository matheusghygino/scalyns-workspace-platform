CREATE TABLE lifecycle_configs (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  inactive_days text NOT NULL DEFAULT '90',
  cadence_tolerance_days text NOT NULL DEFAULT '7',
  thresholds jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
