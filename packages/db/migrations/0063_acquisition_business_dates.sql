ALTER TABLE leads ADD COLUMN IF NOT EXISTS acquired_at timestamptz;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS acquisition_date_source text;
--> statement-breakpoint
ALTER TABLE crm_services ADD COLUMN IF NOT EXISTS occurred_at timestamptz;
ALTER TABLE crm_services ADD COLUMN IF NOT EXISTS occurred_date_source text;
UPDATE crm_services SET
 occurred_at=CASE WHEN scheduled_at<=now() THEN scheduled_at WHEN completed_at<=now() THEN completed_at END,
 occurred_date_source=CASE WHEN scheduled_at<=now() THEN 'confirmed_schedule' WHEN completed_at<=now() THEN 'completed_at' END
 WHERE status='completed' AND occurred_at IS NULL;
--> statement-breakpoint
CREATE TABLE crm_acquisition_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 request_key text NOT NULL, contact_id uuid,
 lead_id uuid, occurred_at timestamptz NOT NULL,
 source text NOT NULL, date_source text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT crm_acquisition_requests_contact_tenant_fk FOREIGN KEY(workspace_id,contact_id) REFERENCES contacts(workspace_id,id),
 CONSTRAINT crm_acquisition_requests_lead_tenant_fk FOREIGN KEY(workspace_id,lead_id) REFERENCES leads(workspace_id,id)
);
CREATE UNIQUE INDEX crm_acquisition_requests_key_unique ON crm_acquisition_requests(workspace_id,request_key);
CREATE INDEX crm_acquisition_requests_customer_date_index ON crm_acquisition_requests(workspace_id,contact_id,occurred_at);
--> statement-breakpoint
ALTER TABLE ai_reports ADD COLUMN IF NOT EXISTS executive jsonb;
CREATE TABLE ai_report_executive_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, report_id uuid NOT NULL,
 revision integer NOT NULL, executive jsonb NOT NULL, business_metrics jsonb NOT NULL,
 generated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(report_id,workspace_id) REFERENCES ai_reports(id,workspace_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ai_report_executive_revisions_version_unique ON ai_report_executive_revisions(report_id,revision);
