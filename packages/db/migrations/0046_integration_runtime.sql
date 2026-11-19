ALTER TABLE connector_configs ADD COLUMN runtime_lease_token uuid;
ALTER TABLE connector_configs ADD COLUMN runtime_lease_until timestamptz;
--> statement-breakpoint
CREATE TABLE integration_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 connector_config_id uuid NOT NULL, kind text NOT NULL, state text NOT NULL DEFAULT 'pending',
 request_key text NOT NULL, trigger text NOT NULL, requested_by_membership_id uuid REFERENCES workspace_memberships(id) ON DELETE SET NULL,
 connection_version integer NOT NULL, version integer NOT NULL DEFAULT 1,
 attempts integer NOT NULL DEFAULT 0, failures integer NOT NULL DEFAULT 0, max_failures integer NOT NULL DEFAULT 8,
 run_after timestamptz NOT NULL DEFAULT now(), lease_token uuid, lease_until timestamptz, last_error_code text,
 progress jsonb NOT NULL DEFAULT '{}'::jsonb, result jsonb NOT NULL DEFAULT '{}'::jsonb,
 correlation_id uuid NOT NULL DEFAULT gen_random_uuid(), started_at timestamptz, completed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT integration_jobs_workspace_connection_fk FOREIGN KEY(connector_config_id,workspace_id) REFERENCES connector_configs(id,workspace_id) ON DELETE CASCADE,
 CONSTRAINT integration_jobs_state_check CHECK(state IN ('pending','retry','running','succeeded','dead')),
 CONSTRAINT integration_jobs_counters_check CHECK(attempts >= 0 AND failures >= 0 AND max_failures BETWEEN 1 AND 20)
);
CREATE UNIQUE INDEX integration_jobs_id_workspace_unique ON integration_jobs(id,workspace_id);
CREATE UNIQUE INDEX integration_jobs_connection_request_unique ON integration_jobs(connector_config_id,request_key);
CREATE UNIQUE INDEX integration_jobs_connection_active_unique ON integration_jobs(connector_config_id,kind) WHERE state IN ('pending','retry','running');
CREATE INDEX integration_jobs_claim_index ON integration_jobs(state,run_after,lease_until);
CREATE INDEX integration_jobs_connection_created_index ON integration_jobs(workspace_id,connector_config_id,created_at);
--> statement-breakpoint
CREATE TABLE integration_job_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, job_id uuid NOT NULL,
 attempt integer NOT NULL, state text NOT NULL DEFAULT 'running', lease_token uuid NOT NULL, connection_version integer NOT NULL,
 executed_by text NOT NULL DEFAULT 'native-integration-worker', error_code text, result jsonb NOT NULL DEFAULT '{}'::jsonb,
 started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 CONSTRAINT integration_job_attempts_workspace_job_fk FOREIGN KEY(job_id,workspace_id) REFERENCES integration_jobs(id,workspace_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX integration_job_attempts_job_attempt_unique ON integration_job_attempts(job_id,attempt);
--> statement-breakpoint
CREATE TABLE integration_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version integer NOT NULL DEFAULT 1, workspace_id uuid NOT NULL,
 connector_config_id uuid NOT NULL, job_id uuid NOT NULL, provider text NOT NULL, type text NOT NULL, source text NOT NULL,
 resource_type text NOT NULL DEFAULT 'integration_job', resource_id uuid NOT NULL, correlation_id uuid NOT NULL,
 causation_id uuid, dedupe_key text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), received_at timestamptz NOT NULL DEFAULT now(),
 payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 CONSTRAINT integration_events_workspace_connection_fk FOREIGN KEY(connector_config_id,workspace_id) REFERENCES connector_configs(id,workspace_id) ON DELETE CASCADE,
 CONSTRAINT integration_events_workspace_job_fk FOREIGN KEY(job_id,workspace_id) REFERENCES integration_jobs(id,workspace_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX integration_events_connection_dedupe_unique ON integration_events(connector_config_id,dedupe_key);
CREATE INDEX integration_events_job_created_index ON integration_events(job_id,received_at);
--> statement-breakpoint
ALTER TABLE jobber_sync_runs ADD COLUMN integration_job_id uuid REFERENCES integration_jobs(id) ON DELETE SET NULL;
ALTER TABLE jobber_sync_runs ADD COLUMN integration_attempt integer;
-- No jobs, consumers or automations are activated by migration. Runtime adoption is explicit.
