ALTER TABLE "email_threads" ADD COLUMN IF NOT EXISTS "folder" text DEFAULT 'inbox' NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN IF NOT EXISTS "folder" text DEFAULT 'inbox' NOT NULL;
--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN IF NOT EXISTS "read_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "email_messages"
SET "folder" = 'sent'
WHERE "direction" = 'outbound'
  AND "folder" = 'inbox';
--> statement-breakpoint
UPDATE "email_threads"
SET "folder" = 'sent'
WHERE "id" IN (
  SELECT DISTINCT "thread_id"
  FROM "email_messages"
  WHERE "direction" = 'outbound'
    AND "thread_id" IS NOT NULL
)
AND "folder" = 'inbox';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_messages_workspace_folder_index" ON "email_messages" ("workspace_id", "folder", "created_at");
