ALTER TABLE sms_campaign_recipients ADD COLUMN IF NOT EXISTS error_details jsonb;
--> statement-breakpoint
ALTER TABLE sms_delivery_jobs ADD COLUMN IF NOT EXISTS last_error_details jsonb;
--> statement-breakpoint
ALTER TABLE ai_action_applications DROP CONSTRAINT IF EXISTS ai_action_applications_kind_check;
--> statement-breakpoint
ALTER TABLE ai_action_applications ADD CONSTRAINT ai_action_applications_kind_check CHECK (kind IN ('activity', 'activity_update', 'work_request', 'work_request_update'));
