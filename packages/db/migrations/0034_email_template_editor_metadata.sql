ALTER TABLE "email_templates" ADD COLUMN "editor_type" text DEFAULT 'code' NOT NULL;
ALTER TABLE "email_templates" ADD COLUMN "design_json" jsonb;
ALTER TABLE "email_templates" ADD COLUMN "preview_text" text;
