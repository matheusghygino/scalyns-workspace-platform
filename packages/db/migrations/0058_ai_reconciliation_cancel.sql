ALTER TABLE ai_reconciliation_runs DROP CONSTRAINT IF EXISTS ai_reconciliation_runs_state_check;
--> statement-breakpoint
ALTER TABLE ai_reconciliation_runs ADD CONSTRAINT ai_reconciliation_runs_state_check CHECK(state IN ('pending','running','completed','failed','canceled'));
