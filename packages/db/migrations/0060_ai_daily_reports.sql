ALTER TABLE ai_reconciliation_runs ADD COLUMN archived_at timestamptz;
--> statement-breakpoint
CREATE TABLE ai_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 rule_id uuid NOT NULL, job_id uuid NOT NULL, requested_by_membership_id uuid NOT NULL,
 request_key text NOT NULL, scheduled_day text, name text NOT NULL, timezone text NOT NULL, locale text NOT NULL,
 window_start timestamptz NOT NULL, window_end timestamptz NOT NULL, state text NOT NULL DEFAULT 'queued',
 config jsonb NOT NULL DEFAULT '{}', metrics jsonb, coverage jsonb NOT NULL DEFAULT '{}', narrative jsonb, synthesis jsonb NOT NULL DEFAULT '{}',
 total_items integer NOT NULL DEFAULT 0, processed_items integer NOT NULL DEFAULT 0, failed_items integer NOT NULL DEFAULT 0,
 error_code text, version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz, archived_at timestamptz,
 FOREIGN KEY(rule_id,workspace_id) REFERENCES ai_rules(id,workspace_id),
 FOREIGN KEY(job_id,workspace_id) REFERENCES integration_jobs(id,workspace_id),
 FOREIGN KEY(requested_by_membership_id,workspace_id) REFERENCES workspace_memberships(id,workspace_id),
 CONSTRAINT ai_reports_state_check CHECK(state IN ('queued','collecting','analyzing','summarizing','ready','partial','failed','canceled')),
 CONSTRAINT ai_reports_window_check CHECK(window_end > window_start)
);
CREATE UNIQUE INDEX ai_reports_id_workspace_unique ON ai_reports(id,workspace_id);
CREATE UNIQUE INDEX ai_reports_workspace_request_unique ON ai_reports(workspace_id,request_key);
CREATE UNIQUE INDEX ai_reports_rule_day_unique ON ai_reports(rule_id,scheduled_day);
CREATE INDEX ai_reports_workspace_created_index ON ai_reports(workspace_id,created_at);
--> statement-breakpoint
CREATE TABLE ai_report_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, report_id uuid NOT NULL,
 conversation_id uuid NOT NULL, lead_id uuid, contact_id uuid, name text NOT NULL, person_key text NOT NULL,
 state text NOT NULL DEFAULT 'pending', context jsonb NOT NULL DEFAULT '{}', sources jsonb NOT NULL DEFAULT '[]',
 outputs jsonb NOT NULL DEFAULT '[]', warnings jsonb NOT NULL DEFAULT '[]', next_chunk integer NOT NULL DEFAULT 0,
 chunk_count integer NOT NULL DEFAULT 0, error_code text, updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(report_id,workspace_id) REFERENCES ai_reports(id,workspace_id) ON DELETE CASCADE,
 FOREIGN KEY(conversation_id,workspace_id) REFERENCES communication_conversations(id,workspace_id),
 FOREIGN KEY(lead_id,workspace_id) REFERENCES leads(id,workspace_id),
 FOREIGN KEY(contact_id,workspace_id) REFERENCES contacts(id,workspace_id)
);
CREATE UNIQUE INDEX ai_report_items_id_workspace_unique ON ai_report_items(id,workspace_id);
CREATE UNIQUE INDEX ai_report_items_report_conversation_unique ON ai_report_items(report_id,conversation_id);
CREATE INDEX ai_report_items_report_state_index ON ai_report_items(report_id,state);
--> statement-breakpoint
CREATE TABLE ai_report_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, report_id uuid NOT NULL, item_id uuid NOT NULL,
 kind text NOT NULL, title text NOT NULL, description text NOT NULL, priority text NOT NULL DEFAULT 'normal', due_at timestamptz,
 owner_membership_id uuid, payload jsonb NOT NULL DEFAULT '{}', evidence jsonb NOT NULL DEFAULT '[]', dedupe_key text NOT NULL,
 state text NOT NULL DEFAULT 'suggested', resource_id uuid, resource_type text, error_code text, version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(report_id,workspace_id) REFERENCES ai_reports(id,workspace_id) ON DELETE CASCADE,
 FOREIGN KEY(item_id,workspace_id) REFERENCES ai_report_items(id,workspace_id),
 CONSTRAINT ai_report_actions_state_check CHECK(state IN ('suggested','applied','discarded')),
 CONSTRAINT ai_report_actions_kind_check CHECK(kind IN ('activity','work_request','stage'))
);
CREATE UNIQUE INDEX ai_report_actions_report_dedupe_unique ON ai_report_actions(report_id,dedupe_key);
--> statement-breakpoint
CREATE TABLE ai_report_effects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 dedupe_key text NOT NULL, resource_id uuid NOT NULL, resource_type text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ai_report_effects_workspace_dedupe_unique ON ai_report_effects(workspace_id,dedupe_key);
--> statement-breakpoint
CREATE TABLE ai_report_usage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, report_id uuid NOT NULL, connection_id uuid NOT NULL,
 request_key text NOT NULL, attempt integer NOT NULL, model text NOT NULL, day text NOT NULL, state text NOT NULL DEFAULT 'reserved',
 reserved_tokens integer NOT NULL, input_tokens integer, output_tokens integer, total_tokens integer, provider_request_id text,
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 FOREIGN KEY(report_id,workspace_id) REFERENCES ai_reports(id,workspace_id) ON DELETE CASCADE,
 FOREIGN KEY(connection_id,workspace_id) REFERENCES connector_configs(id,workspace_id),
 CONSTRAINT ai_report_usage_state_check CHECK(state IN ('reserved','known','unknown','rejected'))
);
CREATE UNIQUE INDEX ai_report_usage_request_attempt_unique ON ai_report_usage(report_id,request_key,attempt);
CREATE INDEX ai_report_usage_connection_day_index ON ai_report_usage(connection_id,day);
--> statement-breakpoint
-- Repair only reconciliation analyses rejected before inference by the imported-content toggle.
UPDATE ai_analyses a SET state='pending',error_code=NULL,version=version+1,updated_at=now()
WHERE a.state='failed' AND a.error_code='ai_rule_disabled'
 AND NOT EXISTS(SELECT 1 FROM ai_usage u WHERE u.analysis_id=a.id)
 AND EXISTS(SELECT 1 FROM ai_reconciliation_items i JOIN ai_reconciliation_runs r ON r.id=i.run_id
   JOIN ai_rules ar ON ar.id=r.rule_id WHERE i.analysis_id=a.id AND r.state<>'canceled' AND ar.enabled AND ar.version=a.rule_version);
--> statement-breakpoint
UPDATE integration_jobs j SET trigger='reconciliation',state='pending',failures=0,lease_token=NULL,lease_until=NULL,
 last_error_code=NULL,completed_at=NULL,run_after=now(),updated_at=now(),version=version+1
WHERE j.last_error_code='ai_rule_disabled' AND EXISTS(SELECT 1 FROM ai_analyses a JOIN ai_reconciliation_items i ON i.analysis_id=a.id
 JOIN ai_reconciliation_runs r ON r.id=i.run_id WHERE a.job_id=j.id AND a.state='pending' AND r.state<>'canceled');
--> statement-breakpoint
UPDATE integration_jobs j SET trigger='reconciliation' WHERE j.trigger='scheduled'
 AND j.state IN ('pending','retry') AND EXISTS(SELECT 1 FROM ai_analyses a JOIN ai_reconciliation_items i ON i.analysis_id=a.id WHERE a.job_id=j.id);
--> statement-breakpoint
UPDATE ai_reconciliation_items i SET state='pending',error_code=NULL,updated_at=now()
WHERE i.error_code='ai_rule_disabled' AND EXISTS(SELECT 1 FROM ai_analyses a WHERE a.id=i.analysis_id AND a.state='pending');
