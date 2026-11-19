-- Additive: scheduler metadata only. No flow or run is created by this migration.
ALTER TABLE automation_flows ADD COLUMN next_run_at timestamptz;
ALTER TABLE automation_runs ADD COLUMN progress jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX automation_flows_schedule_index ON automation_flows(status,trigger_type,next_run_at);

