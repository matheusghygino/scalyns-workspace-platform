ALTER TABLE ai_reconciliation_runs ADD COLUMN IF NOT EXISTS window_start timestamp with time zone;
--> statement-breakpoint
ALTER TABLE ai_reconciliation_runs ADD COLUMN IF NOT EXISTS window_end timestamp with time zone;
--> statement-breakpoint
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS source_start timestamp with time zone;
--> statement-breakpoint
ALTER TABLE ai_analyses ADD COLUMN IF NOT EXISTS source_end timestamp with time zone;
