ALTER TABLE ai_report_actions DROP CONSTRAINT IF EXISTS ai_report_actions_kind_check;
--> statement-breakpoint
ALTER TABLE ai_report_actions ADD CONSTRAINT ai_report_actions_kind_check CHECK(kind IN ('activity','work_request','stage','contact_create','contact_update','lead_create','lead_update','lead_reopen'));
