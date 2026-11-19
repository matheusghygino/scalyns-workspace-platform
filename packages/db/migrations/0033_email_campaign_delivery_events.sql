ALTER TABLE "email_campaign_recipients" ADD COLUMN IF NOT EXISTS "provider_message_id" text;
ALTER TABLE "email_campaign_recipients" ADD COLUMN IF NOT EXISTS "delivered_at" timestamp with time zone;
ALTER TABLE "email_campaign_recipients" ADD COLUMN IF NOT EXISTS "delayed_at" timestamp with time zone;
ALTER TABLE "email_campaign_recipients" ADD COLUMN IF NOT EXISTS "bounced_at" timestamp with time zone;
ALTER TABLE "email_campaign_recipients" ADD COLUMN IF NOT EXISTS "complained_at" timestamp with time zone;
ALTER TABLE "email_campaign_recipients" ADD COLUMN IF NOT EXISTS "held_at" timestamp with time zone;

CREATE INDEX IF NOT EXISTS "email_campaign_recipients_provider_message_index" ON "email_campaign_recipients" ("workspace_id", "provider_message_id");
