-- Additive: daily reconciliation is opt-in and creates no runs until a rule enables it.
CREATE UNIQUE INDEX contacts_workspace_id_unique ON contacts(workspace_id,id);
--> statement-breakpoint
CREATE TABLE ai_reconciliation_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 rule_id uuid NOT NULL, job_id uuid NOT NULL, day text NOT NULL, timezone text NOT NULL,
 state text NOT NULL DEFAULT 'pending', total_items integer NOT NULL DEFAULT 0, processed_items integer NOT NULL DEFAULT 0,
 review_items integer NOT NULL DEFAULT 0, created_leads integer NOT NULL DEFAULT 0, applied_actions integer NOT NULL DEFAULT 0,
 error_code text, summary jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 started_at timestamptz, completed_at timestamptz,
 CONSTRAINT ai_reconciliation_runs_rule_tenant_fk FOREIGN KEY(rule_id,workspace_id) REFERENCES ai_rules(id,workspace_id),
 CONSTRAINT ai_reconciliation_runs_job_tenant_fk FOREIGN KEY(job_id,workspace_id) REFERENCES integration_jobs(id,workspace_id),
 CONSTRAINT ai_reconciliation_runs_state_check CHECK(state IN ('pending','running','completed','failed'))
);
CREATE UNIQUE INDEX ai_reconciliation_runs_id_workspace_unique ON ai_reconciliation_runs(id,workspace_id);
CREATE UNIQUE INDEX ai_reconciliation_runs_rule_day_unique ON ai_reconciliation_runs(rule_id,day);
CREATE UNIQUE INDEX ai_reconciliation_runs_job_unique ON ai_reconciliation_runs(job_id);
CREATE INDEX ai_reconciliation_runs_workspace_created_index ON ai_reconciliation_runs(workspace_id,created_at);
--> statement-breakpoint
CREATE TABLE ai_reconciliation_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 run_id uuid NOT NULL, conversation_id uuid, analysis_id uuid, contact_id uuid, lead_id uuid, phone text, fingerprint text NOT NULL,
 state text NOT NULL DEFAULT 'pending', classification text, confidence text, summary text,
 evidence jsonb NOT NULL DEFAULT '[]'::jsonb, proposed_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
 applied_actions jsonb NOT NULL DEFAULT '[]'::jsonb, error_code text, reviewed_by_membership_id uuid,
 reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT ai_reconciliation_items_run_tenant_fk FOREIGN KEY(run_id,workspace_id) REFERENCES ai_reconciliation_runs(id,workspace_id) ON DELETE CASCADE,
 CONSTRAINT ai_reconciliation_items_conversation_tenant_fk FOREIGN KEY(workspace_id,conversation_id) REFERENCES communication_conversations(workspace_id,id),
 CONSTRAINT ai_reconciliation_items_analysis_tenant_fk FOREIGN KEY(workspace_id,analysis_id) REFERENCES ai_analyses(workspace_id,id),
 CONSTRAINT ai_reconciliation_items_contact_tenant_fk FOREIGN KEY(workspace_id,contact_id) REFERENCES contacts(workspace_id,id),
 CONSTRAINT ai_reconciliation_items_lead_tenant_fk FOREIGN KEY(workspace_id,lead_id) REFERENCES leads(workspace_id,id),
 CONSTRAINT ai_reconciliation_items_reviewer_tenant_fk FOREIGN KEY(workspace_id,reviewed_by_membership_id) REFERENCES workspace_memberships(workspace_id,id),
 CONSTRAINT ai_reconciliation_items_state_check CHECK(state IN ('pending','processing','applied','review','skipped','failed'))
);
CREATE UNIQUE INDEX ai_reconciliation_items_id_workspace_unique ON ai_reconciliation_items(id,workspace_id);
CREATE UNIQUE INDEX ai_reconciliation_items_run_fingerprint_unique ON ai_reconciliation_items(run_id,fingerprint);
CREATE INDEX ai_reconciliation_items_run_state_index ON ai_reconciliation_items(run_id,state);
CREATE INDEX ai_reconciliation_items_workspace_conversation_index ON ai_reconciliation_items(workspace_id,conversation_id);
CREATE INDEX ai_reconciliation_items_analysis_index ON ai_reconciliation_items(analysis_id);
