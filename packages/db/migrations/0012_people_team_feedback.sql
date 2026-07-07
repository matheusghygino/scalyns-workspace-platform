CREATE TABLE "team_feedbacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"author_membership_id" uuid,
	"type" text DEFAULT 'note' NOT NULL,
	"comment" text NOT NULL,
	"visibility" text DEFAULT 'manager_only' NOT NULL,
	"feedback_date" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "team_feedbacks" ADD CONSTRAINT "team_feedbacks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_feedbacks" ADD CONSTRAINT "team_feedbacks_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_feedbacks" ADD CONSTRAINT "team_feedbacks_author_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("author_membership_id") REFERENCES "public"."workspace_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_feedbacks_team_created_index" ON "team_feedbacks" USING btree ("team_id","created_at");--> statement-breakpoint
CREATE INDEX "team_feedbacks_workspace_created_index" ON "team_feedbacks" USING btree ("workspace_id","created_at");
