CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"full_name" text NOT NULL,
	"primary_email" text,
	"primary_phone" text,
	"avatar_url" text,
	"employee_type" text DEFAULT 'full_time' NOT NULL,
	"employee_status" text DEFAULT 'active' NOT NULL,
	"hire_date" timestamp with time zone,
	"termination_date" timestamp with time zone,
	"department" text,
	"position" text,
	"primary_team_id" uuid,
	"supervisor_employee_id" uuid,
	"linked_user_id" uuid,
	"linked_contact_id" uuid,
	"performance_score" text DEFAULT '0' NOT NULL,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by_membership_id" uuid,
	"updated_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "employee_feedbacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"author_membership_id" uuid,
	"type" text DEFAULT 'note' NOT NULL,
	"comment" text NOT NULL,
	"visibility" text DEFAULT 'manager_only' NOT NULL,
	"feedback_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "employee_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"reviewer_membership_id" uuid,
	"period" text NOT NULL,
	"overall_score" text DEFAULT '0' NOT NULL,
	"comments" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "employee_attendance_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"recorded_by_membership_id" uuid,
	"record_date" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'present' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_primary_team_id_teams_id_fk" FOREIGN KEY ("primary_team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_supervisor_employee_id_employees_id_fk" FOREIGN KEY ("supervisor_employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_linked_user_id_users_id_fk" FOREIGN KEY ("linked_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_linked_contact_id_contacts_id_fk" FOREIGN KEY ("linked_contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_created_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("created_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_updated_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("updated_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_feedbacks" ADD CONSTRAINT "employee_feedbacks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_feedbacks" ADD CONSTRAINT "employee_feedbacks_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_feedbacks" ADD CONSTRAINT "employee_feedbacks_author_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("author_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_reviews" ADD CONSTRAINT "employee_reviews_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_reviews" ADD CONSTRAINT "employee_reviews_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_reviews" ADD CONSTRAINT "employee_reviews_reviewer_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("reviewer_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_attendance_records" ADD CONSTRAINT "employee_attendance_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_attendance_records" ADD CONSTRAINT "employee_attendance_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_attendance_records" ADD CONSTRAINT "employee_attendance_recorded_by_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("recorded_by_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employees_workspace_archived_index" ON "employees" USING btree ("workspace_id","archived_at");--> statement-breakpoint
CREATE INDEX "employees_workspace_name_index" ON "employees" USING btree ("workspace_id","full_name");--> statement-breakpoint
CREATE INDEX "employees_workspace_status_index" ON "employees" USING btree ("workspace_id","employee_status");--> statement-breakpoint
CREATE INDEX "employees_workspace_team_index" ON "employees" USING btree ("workspace_id","primary_team_id");--> statement-breakpoint
CREATE INDEX "employee_feedbacks_employee_created_index" ON "employee_feedbacks" USING btree ("employee_id","created_at");--> statement-breakpoint
CREATE INDEX "employee_feedbacks_workspace_created_index" ON "employee_feedbacks" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "employee_reviews_employee_created_index" ON "employee_reviews" USING btree ("employee_id","created_at");--> statement-breakpoint
CREATE INDEX "employee_reviews_workspace_status_index" ON "employee_reviews" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "employee_attendance_employee_date_index" ON "employee_attendance_records" USING btree ("employee_id","record_date");--> statement-breakpoint
CREATE INDEX "employee_attendance_workspace_date_index" ON "employee_attendance_records" USING btree ("workspace_id","record_date");--> statement-breakpoint
CREATE INDEX "employee_attendance_workspace_status_index" ON "employee_attendance_records" USING btree ("workspace_id","status");
