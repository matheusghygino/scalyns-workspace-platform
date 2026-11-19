ALTER TABLE communication_calls ADD COLUMN IF NOT EXISTS content jsonb NOT NULL DEFAULT '{}'::jsonb;
--> statement-breakpoint
ALTER TABLE communication_calls ADD COLUMN IF NOT EXISTS content_status text;
--> statement-breakpoint
ALTER TABLE communication_calls ADD COLUMN IF NOT EXISTS content_fetched_at timestamptz;
--> statement-breakpoint
ALTER TABLE communication_calls ADD COLUMN IF NOT EXISTS content_error text;
--> statement-breakpoint
ALTER TABLE ai_report_items ALTER COLUMN conversation_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE ai_report_items ADD COLUMN IF NOT EXISTS call_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
