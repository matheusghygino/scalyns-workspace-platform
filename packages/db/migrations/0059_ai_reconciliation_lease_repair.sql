UPDATE connector_configs c
SET runtime_lease_token = NULL, runtime_lease_until = NULL
WHERE EXISTS (
  SELECT 1 FROM integration_jobs j
  WHERE j.connector_config_id = c.id
    AND j.kind = 'ai.reconciliation'
    AND j.state = 'running'
    AND j.failures >= j.max_failures
);
--> statement-breakpoint
UPDATE integration_jobs
SET state = 'retry',
    failures = 0,
    lease_token = NULL,
    lease_until = NULL,
    run_after = now(),
    last_error_code = NULL,
    completed_at = NULL,
    updated_at = now(),
    version = version + 1
WHERE kind = 'ai.reconciliation'
  AND state = 'running'
  AND failures >= max_failures;
