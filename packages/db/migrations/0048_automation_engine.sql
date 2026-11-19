-- Additive workflow engine. No flow, run or event is created by this migration.
ALTER TABLE automation_flows ADD COLUMN version integer NOT NULL DEFAULT 1;
ALTER TABLE automation_flows ADD COLUMN definition jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE automation_flows ADD COLUMN run_as_membership_id uuid REFERENCES workspace_memberships(id) ON DELETE SET NULL;
ALTER TABLE automation_flows ADD COLUMN activated_at timestamptz;
UPDATE automation_flows SET run_as_membership_id = created_by_membership_id WHERE run_as_membership_id IS NULL;
CREATE INDEX automation_flows_workspace_trigger_status_index ON automation_flows(workspace_id, trigger_type, status);
--> statement-breakpoint
CREATE TABLE automation_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 type text NOT NULL, resource_type text NOT NULL, resource_id uuid, dedupe_key text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}'::jsonb, occurred_at timestamptz NOT NULL DEFAULT now(), received_at timestamptz NOT NULL DEFAULT now(),
 depth integer NOT NULL DEFAULT 0, causation_run_id uuid, processed_at timestamptz,
 CONSTRAINT automation_events_depth_check CHECK(depth BETWEEN 0 AND 3)
);
CREATE UNIQUE INDEX automation_events_workspace_type_dedupe_unique ON automation_events(workspace_id,type,dedupe_key);
CREATE INDEX automation_events_workspace_created_index ON automation_events(workspace_id,received_at);
--> statement-breakpoint
ALTER TABLE automation_runs ADD COLUMN event_id uuid REFERENCES automation_events(id) ON DELETE SET NULL;
ALTER TABLE automation_runs ADD COLUMN flow_version integer NOT NULL DEFAULT 1;
ALTER TABLE automation_runs ADD COLUMN definition_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE automation_runs ADD COLUMN run_as_membership_id uuid REFERENCES workspace_memberships(id) ON DELETE SET NULL;
ALTER TABLE automation_runs ADD COLUMN dedupe_key text;
ALTER TABLE automation_runs ADD COLUMN correlation_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE automation_runs ADD COLUMN causation_run_id uuid;
ALTER TABLE automation_runs ADD COLUMN depth integer NOT NULL DEFAULT 0;
ALTER TABLE automation_runs ADD COLUMN attempts integer NOT NULL DEFAULT 0;
ALTER TABLE automation_runs ADD COLUMN max_attempts integer NOT NULL DEFAULT 3;
ALTER TABLE automation_runs ADD COLUMN run_after timestamptz NOT NULL DEFAULT now();
ALTER TABLE automation_runs ADD COLUMN resume_at timestamptz;
ALTER TABLE automation_runs ADD COLUMN lease_token uuid;
ALTER TABLE automation_runs ADD COLUMN lease_until timestamptz;
ALTER TABLE automation_runs ADD COLUMN started_at timestamptz;
ALTER TABLE automation_runs ADD COLUMN completed_at timestamptz;
ALTER TABLE automation_runs ADD COLUMN cancelled_at timestamptz;
ALTER TABLE automation_runs ADD CONSTRAINT automation_runs_depth_check CHECK(depth BETWEEN 0 AND 3);
CREATE INDEX automation_runs_queue_index ON automation_runs(status,run_after,lease_until);
CREATE UNIQUE INDEX automation_runs_workspace_automation_dedupe_unique ON automation_runs(workspace_id,automation_id,dedupe_key);
CREATE INDEX automation_runs_workspace_resource_index ON automation_runs(workspace_id,resource_type,resource_id,created_at);
--> statement-breakpoint
CREATE TABLE automation_run_steps (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL,
 run_id uuid NOT NULL REFERENCES automation_runs(id) ON DELETE CASCADE,
 step_id text NOT NULL, step_type text NOT NULL, status text NOT NULL,
 attempt integer NOT NULL DEFAULT 1, effect_started boolean NOT NULL DEFAULT false,
 input jsonb NOT NULL DEFAULT '{}'::jsonb, output jsonb NOT NULL DEFAULT '{}'::jsonb,
 error_code text, started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE UNIQUE INDEX automation_run_steps_run_step_unique ON automation_run_steps(run_id,step_id);
CREATE INDEX automation_run_steps_workspace_run_index ON automation_run_steps(workspace_id,run_id,started_at);
