ALTER TABLE "reconciliation_scan_runs" ADD COLUMN "heartbeat_at" timestamp with time zone;
ALTER TABLE "reconciliation_scan_runs" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;
ALTER TABLE "reconciliation_scan_runs" ADD COLUMN "max_attempts" integer DEFAULT 3 NOT NULL;

UPDATE "reconciliation_scan_runs"
SET "heartbeat_at" = COALESCE("started_at", "requested_at")
WHERE "state" = 'running' AND "heartbeat_at" IS NULL;

CREATE INDEX "reconciliation_scan_runs_heartbeat_index"
  ON "reconciliation_scan_runs" ("state", "heartbeat_at", "lease_until");
