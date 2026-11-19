CREATE TABLE IF NOT EXISTS ai_action_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  analysis_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  dedupe_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('activity', 'work_request')),
  resource_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_actions_analysis_tenant_fk FOREIGN KEY (analysis_id, workspace_id) REFERENCES ai_analyses(id, workspace_id) ON DELETE CASCADE,
  CONSTRAINT ai_actions_lead_tenant_fk FOREIGN KEY (workspace_id, lead_id) REFERENCES leads(workspace_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS ai_action_applications_dedupe_unique ON ai_action_applications(workspace_id, lead_id, dedupe_key);
