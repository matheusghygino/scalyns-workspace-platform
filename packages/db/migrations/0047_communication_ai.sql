-- Additive: no provider, rule, schedule or analysis is enabled by this migration.
ALTER TABLE communication_conversations ADD COLUMN lead_link_source text NOT NULL DEFAULT 'inferred';
CREATE UNIQUE INDEX leads_workspace_id_unique ON leads(workspace_id,id);
CREATE UNIQUE INDEX communication_conversations_workspace_id_unique ON communication_conversations(workspace_id,id);
DROP INDEX integration_jobs_connection_active_unique;
CREATE UNIQUE INDEX integration_jobs_connection_active_unique ON integration_jobs(connector_config_id,kind) WHERE kind='jobber.sync' AND state IN ('pending','retry','running');
--> statement-breakpoint
CREATE TABLE ai_rules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 connection_id uuid NOT NULL, source_connection_id uuid NOT NULL, pipeline_id uuid NOT NULL, run_as_membership_id uuid NOT NULL,
 name text NOT NULL, enabled boolean NOT NULL DEFAULT false, schedule_enabled boolean NOT NULL DEFAULT false,
 activated_at timestamptz NOT NULL DEFAULT now(), config jsonb NOT NULL DEFAULT '{}'::jsonb,
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT ai_rules_connection_tenant_fk FOREIGN KEY(connection_id,workspace_id) REFERENCES connector_configs(id,workspace_id),
 CONSTRAINT ai_rules_source_tenant_fk FOREIGN KEY(source_connection_id,workspace_id) REFERENCES connector_configs(id,workspace_id),
 CONSTRAINT ai_rules_pipeline_tenant_fk FOREIGN KEY(workspace_id,pipeline_id) REFERENCES pipelines(workspace_id,id),
 CONSTRAINT ai_rules_principal_tenant_fk FOREIGN KEY(workspace_id,run_as_membership_id) REFERENCES workspace_memberships(workspace_id,id)
);
CREATE UNIQUE INDEX ai_rules_id_workspace_unique ON ai_rules(id,workspace_id);
CREATE INDEX ai_rules_schedule_index ON ai_rules(enabled,schedule_enabled,updated_at);
--> statement-breakpoint
CREATE TABLE ai_analyses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 rule_id uuid NOT NULL, rule_version integer NOT NULL, job_id uuid NOT NULL, lead_id uuid NOT NULL, conversation_id uuid NOT NULL,
 requested_by_membership_id uuid NOT NULL, connection_version integer NOT NULL, source_connection_version integer NOT NULL,
 source_revision text NOT NULL, lead_snapshot_hash text NOT NULL, dedupe_key text NOT NULL, model text NOT NULL, prompt_version text NOT NULL,
 state text NOT NULL DEFAULT 'pending', error_code text, context jsonb NOT NULL DEFAULT '{}'::jsonb, output jsonb,
 applied_changes jsonb NOT NULL DEFAULT '[]'::jsonb, reviewed_by_membership_id uuid REFERENCES workspace_memberships(id) ON DELETE SET NULL,
 reviewed_at timestamptz, version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT ai_analyses_rule_tenant_fk FOREIGN KEY(rule_id,workspace_id) REFERENCES ai_rules(id,workspace_id),
 CONSTRAINT ai_analyses_job_tenant_fk FOREIGN KEY(job_id,workspace_id) REFERENCES integration_jobs(id,workspace_id),
 CONSTRAINT ai_analyses_lead_tenant_fk FOREIGN KEY(workspace_id,lead_id) REFERENCES leads(workspace_id,id),
 CONSTRAINT ai_analyses_conversation_tenant_fk FOREIGN KEY(workspace_id,conversation_id) REFERENCES communication_conversations(workspace_id,id),
 CONSTRAINT ai_analyses_principal_tenant_fk FOREIGN KEY(workspace_id,requested_by_membership_id) REFERENCES workspace_memberships(workspace_id,id),
 CONSTRAINT ai_analyses_state_check CHECK(state IN ('pending','ready','applied','discarded','failed'))
);
CREATE UNIQUE INDEX ai_analyses_id_workspace_unique ON ai_analyses(id,workspace_id);
CREATE UNIQUE INDEX ai_analyses_rule_dedupe_unique ON ai_analyses(rule_id,dedupe_key);
CREATE UNIQUE INDEX ai_analyses_job_unique ON ai_analyses(job_id);
CREATE INDEX ai_analyses_lead_created_index ON ai_analyses(workspace_id,lead_id,created_at);
--> statement-breakpoint
CREATE TABLE ai_usage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, connection_id uuid NOT NULL, analysis_id uuid NOT NULL,
 attempt integer NOT NULL, day text NOT NULL, state text NOT NULL DEFAULT 'reserved', reserved_tokens integer NOT NULL,
 input_tokens integer, cached_input_tokens integer, output_tokens integer, total_tokens integer, estimated_cost_microusd integer,
 pricing_version text NOT NULL, model text NOT NULL, provider_request_id text, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 CONSTRAINT ai_usage_connection_tenant_fk FOREIGN KEY(connection_id,workspace_id) REFERENCES connector_configs(id,workspace_id),
 CONSTRAINT ai_usage_analysis_tenant_fk FOREIGN KEY(analysis_id,workspace_id) REFERENCES ai_analyses(id,workspace_id),
 CONSTRAINT ai_usage_state_check CHECK(state IN ('reserved','known','unknown','rejected')),
 CONSTRAINT ai_usage_tokens_check CHECK(reserved_tokens > 0 AND (total_tokens IS NULL OR total_tokens >= 0))
);
CREATE UNIQUE INDEX ai_usage_analysis_attempt_unique ON ai_usage(analysis_id,attempt);
CREATE INDEX ai_usage_budget_index ON ai_usage(connection_id,day);
--> statement-breakpoint
INSERT INTO permissions(key,description) VALUES
 ('ai.analyses.read','Read communication AI results for accessible CRM leads'),
 ('ai.analyses.run','Request communication AI analysis for accessible CRM leads'),
 ('ai.analyses.apply','Review AI proposals using CRM resource permissions') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
 WHERE r.is_system AND r.key IN ('owner','admin','manager','member','viewer') AND p.key IN ('ai.analyses.read','ai.analyses.run','ai.analyses.apply')
 AND (r.key <> 'viewer' OR p.key='ai.analyses.read') ON CONFLICT DO NOTHING;
