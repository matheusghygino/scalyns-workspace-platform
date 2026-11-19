ALTER TABLE "dashboards" ADD COLUMN "visibility" text DEFAULT 'workspace' NOT NULL;
ALTER TABLE "dashboards" ADD COLUMN "owner_membership_id" uuid;
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_owner_membership_id_workspace_memberships_id_fk" FOREIGN KEY ("owner_membership_id") REFERENCES "workspace_memberships"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "dashboards_workspace_owner_index" ON "dashboards" ("workspace_id", "owner_membership_id", "archived_at");
