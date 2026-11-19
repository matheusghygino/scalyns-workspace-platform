ALTER TABLE "demo_sessions" ADD COLUMN "app_key" text NOT NULL DEFAULT 'crm';
--> statement-breakpoint
ALTER TABLE "demo_sessions" ADD COLUMN "locale" text NOT NULL DEFAULT 'en';
--> statement-breakpoint
ALTER TABLE "demo_sessions" ADD CONSTRAINT "demo_sessions_app_check" CHECK ("app_key" IN ('crm', 'erp'));
--> statement-breakpoint
ALTER TABLE "demo_sessions" ADD CONSTRAINT "demo_sessions_locale_check" CHECK ("locale" IN ('en', 'pt-BR'));
