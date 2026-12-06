ALTER TABLE "leads" ADD COLUMN "stage_entered_at" timestamptz DEFAULT now() NOT NULL;

UPDATE "leads" AS lead
SET "stage_entered_at" = COALESCE(
  (
    SELECT MAX(movement."moved_at")
    FROM "lead_stage_movements" AS movement
    WHERE movement."lead_id" = lead."id"
      AND movement."to_stage_id" = lead."stage_id"
  ),
  lead."updated_at",
  lead."created_at",
  now()
);

CREATE INDEX "leads_workspace_pipeline_stage_dwell_index"
  ON "leads" ("workspace_id", "pipeline_id", "stage_id", "stage_entered_at", "archived_at");