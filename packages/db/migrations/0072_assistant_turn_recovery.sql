ALTER TABLE "assistant_turns" ADD COLUMN "attempt" integer DEFAULT 1 NOT NULL;
ALTER TABLE "assistant_turns" ADD COLUMN "user_message_id" uuid REFERENCES "assistant_messages"("id") ON DELETE SET NULL;
ALTER TABLE "assistant_turns" ADD COLUMN "error_code" text;
ALTER TABLE "assistant_turns" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
