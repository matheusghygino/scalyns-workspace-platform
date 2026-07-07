CREATE TABLE "organization_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"email" text NOT NULL,
	"label" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_phones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"phone" text NOT NULL,
	"label" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_emails" ADD CONSTRAINT "organization_emails_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_phones" ADD CONSTRAINT "organization_phones_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_emails_email_index" ON "organization_emails" USING btree ("email");--> statement-breakpoint
CREATE INDEX "organization_emails_organization_id_index" ON "organization_emails" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organization_phones_organization_id_index" ON "organization_phones" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organization_phones_phone_index" ON "organization_phones" USING btree ("phone");