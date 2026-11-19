CREATE TABLE acquisition_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connector_config_id uuid REFERENCES connector_configs(id) ON DELETE SET NULL,
  source text NOT NULL,
  source_entity text,
  source_id text NOT NULL,
  arrived_at timestamptz,
  status text NOT NULL DEFAULT 'arrived',
  won_at timestamptz,
  contact_name text,
  contact_phone text,
  contact_email text,
  value_amount numeric(14,2),
  value_currency text,
  crm_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  crm_lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  matched_strategy text,
  raw_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX acquisition_leads_source_unique ON acquisition_leads(workspace_id, connector_config_id, source, source_id);
--> statement-breakpoint
CREATE INDEX acquisition_leads_workspace_source_index ON acquisition_leads(workspace_id, source, arrived_at);
--> statement-breakpoint
CREATE INDEX acquisition_leads_workspace_status_index ON acquisition_leads(workspace_id, status, won_at);
--> statement-breakpoint
CREATE INDEX acquisition_leads_workspace_contact_index ON acquisition_leads(workspace_id, crm_contact_id);
--> statement-breakpoint
CREATE TABLE acquisition_sync_state (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connector_config_id uuid NOT NULL REFERENCES connector_configs(id) ON DELETE CASCADE,
  source text NOT NULL,
  last_cursor text,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX acquisition_sync_state_config_source_unique ON acquisition_sync_state(connector_config_id, source);
