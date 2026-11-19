ALTER TABLE "sms_campaign_recipients" ADD COLUMN IF NOT EXISTS "clicked_at" timestamp with time zone;
ALTER TABLE "sms_campaign_recipients" ADD COLUMN IF NOT EXISTS "click_count" integer DEFAULT 0 NOT NULL;
ALTER TABLE "sms_campaign_recipients" ADD COLUMN IF NOT EXISTS "replied_at" timestamp with time zone;
ALTER TABLE "sms_campaign_recipients" ADD COLUMN IF NOT EXISTS "reply_count" integer DEFAULT 0 NOT NULL;
