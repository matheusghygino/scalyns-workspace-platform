ALTER TABLE pipelines ADD COLUMN purpose text NOT NULL DEFAULT 'sales';
--> statement-breakpoint
UPDATE pipelines SET purpose=CASE key WHEN 'follow_up' THEN 'customers' WHEN 're_engagement' THEN 'reactivation' ELSE 'sales' END;
--> statement-breakpoint
UPDATE pipelines SET name='Clientes' WHERE key='follow_up' AND name='Follow-up — Client portfolio';
--> statement-breakpoint
ALTER TABLE leads
  ADD COLUMN record_kind text NOT NULL DEFAULT 'opportunity',
  ADD COLUMN origin_opportunity_id uuid,
  ADD COLUMN scheduled_at timestamptz,
  ADD COLUMN scheduled_source text,
  ADD COLUMN first_service_at timestamptz,
  ADD COLUMN last_service_at timestamptz,
  ADD COLUMN next_service_at timestamptz,
  ADD COLUMN completed_service_count integer NOT NULL DEFAULT 0,
  ADD COLUMN commercial_status text,
  ADD COLUMN commercial_closed_at timestamptz,
  ADD COLUMN commercial_value_amount numeric(14,2),
  ADD COLUMN commercial_value_currency text,
  ADD COLUMN commercial_pipeline_id uuid,
  ADD COLUMN commercial_stage_id uuid,
  ADD COLUMN commercial_frozen_at timestamptz,
  ADD CONSTRAINT leads_origin_opportunity_tenant_fk FOREIGN KEY(workspace_id,origin_opportunity_id) REFERENCES leads(workspace_id,id);
--> statement-breakpoint
CREATE INDEX leads_workspace_kind_index ON leads(workspace_id,record_kind);
--> statement-breakpoint
UPDATE leads l SET record_kind='customer' FROM pipelines p WHERE p.id=l.pipeline_id AND p.workspace_id=l.workspace_id AND (p.purpose='customers' OR (p.purpose='reactivation' AND (l.source='Lifecycle' OR l.custom_fields->>'lifecycleSource'='native')));
--> statement-breakpoint
UPDATE leads SET commercial_status=status,commercial_closed_at=closed_at,commercial_value_amount=value_amount,commercial_value_currency=value_currency,commercial_pipeline_id=pipeline_id,commercial_stage_id=stage_id WHERE record_kind='opportunity';
--> statement-breakpoint
UPDATE leads l SET status='won',closed_at=coalesce(closed_at,CASE WHEN pg_input_is_valid(custom_fields->>'lifecycleFirstServiceAt','timestamptz') THEN (custom_fields->>'lifecycleFirstServiceAt')::timestamptz END) FROM pipelines p,pipeline_stages s WHERE p.id=l.pipeline_id AND s.id=l.stage_id AND p.purpose='customers' AND s.type NOT IN ('lost','archived');
--> statement-breakpoint
CREATE VIEW crm_commercial_leads AS SELECT l.id,l.workspace_id,coalesce(l.commercial_pipeline_id,l.pipeline_id) AS pipeline_id,coalesce(l.commercial_stage_id,l.stage_id) AS stage_id,l.title,l.description,
  CASE WHEN l.commercial_status IS NOT NULL THEN l.commercial_value_amount ELSE l.value_amount END AS value_amount,
  coalesce(l.commercial_value_currency,l.value_currency) AS value_currency,l.source,coalesce(l.commercial_status,l.status) AS status,l.lost_reason,l.primary_contact_id,l.organization_id,l.owner_membership_id,l.created_by_membership_id,l.custom_fields,l.created_at,l.updated_at,
  CASE WHEN l.commercial_status IS NOT NULL THEN l.commercial_closed_at ELSE l.closed_at END AS closed_at,l.archived_at,l.scheduled_at,l.first_service_at,l.last_service_at,l.next_service_at,l.completed_service_count
FROM leads l WHERE l.record_kind='opportunity' OR (l.record_kind='customer' AND l.commercial_status IS NOT NULL);
--> statement-breakpoint
CREATE TABLE crm_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,connector_config_id uuid,
  provider text NOT NULL,source_entity text NOT NULL,external_id text NOT NULL,job_external_id text,contact_id uuid,lead_id uuid,title text NOT NULL,
  status text NOT NULL CHECK(status IN ('scheduled','completed','cancelled','unknown')),scheduled_at timestamptz,completed_at timestamptz,counts_as_service boolean NOT NULL DEFAULT true,
  value_amount numeric(14,2),value_currency text,value_basis text,metadata jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_services_contact_tenant_fk FOREIGN KEY(workspace_id,contact_id) REFERENCES contacts(workspace_id,id),
  CONSTRAINT crm_services_lead_tenant_fk FOREIGN KEY(workspace_id,lead_id) REFERENCES leads(workspace_id,id),
  CONSTRAINT crm_services_connection_tenant_fk FOREIGN KEY(connector_config_id,workspace_id) REFERENCES connector_configs(id,workspace_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX crm_services_source_unique ON crm_services(workspace_id,connector_config_id,provider,source_entity,external_id) NULLS NOT DISTINCT;
--> statement-breakpoint
CREATE INDEX crm_services_contact_dates_index ON crm_services(workspace_id,contact_id,status,scheduled_at);
--> statement-breakpoint
CREATE INDEX crm_services_lead_dates_index ON crm_services(workspace_id,lead_id,completed_at);
--> statement-breakpoint
INSERT INTO crm_services(workspace_id,connector_config_id,provider,source_entity,external_id,job_external_id,contact_id,lead_id,title,status,scheduled_at,completed_at,metadata)
SELECT v.workspace_id,v.connector_config_id,'jobber','visit',v.jobber_id,v.job_jobber_id,c.id,l.id,coalesce(v.title,'Jobber service'),
 CASE WHEN lower(coalesce(v.visit_status,'')) IN ('cancelled','canceled','deleted') THEN 'cancelled' WHEN v.completed_at<=now() OR v.is_complete='true' OR lower(coalesce(v.visit_status,'')) IN ('complete','completed','done') THEN 'completed' WHEN v.start_at IS NOT NULL THEN 'scheduled' ELSE 'unknown' END,
 v.start_at,CASE WHEN v.completed_at<=now() THEN v.completed_at WHEN (v.is_complete='true' OR lower(coalesce(v.visit_status,'')) IN ('complete','completed','done')) AND coalesce(v.end_at,v.start_at)<=now() THEN coalesce(v.end_at,v.start_at) END,jsonb_build_object('completionDateSource',CASE WHEN v.completed_at IS NOT NULL THEN 'completed_at' ELSE 'confirmed_schedule' END)
FROM jobber_visits v LEFT JOIN jobber_crm_links cl ON cl.workspace_id=v.workspace_id AND cl.connector_config_id=v.connector_config_id AND cl.jobber_entity='client' AND cl.jobber_id=v.client_jobber_id AND cl.crm_entity='contact'
LEFT JOIN contacts c ON c.id=cl.crm_id AND c.workspace_id=v.workspace_id AND c.archived_at IS NULL
LEFT JOIN jobber_crm_links jl ON jl.workspace_id=v.workspace_id AND jl.connector_config_id=v.connector_config_id AND jl.jobber_entity='job' AND jl.jobber_id=v.job_jobber_id AND jl.crm_entity='lead'
LEFT JOIN leads l ON l.id=jl.crm_id AND l.workspace_id=v.workspace_id AND l.archived_at IS NULL;
--> statement-breakpoint
INSERT INTO crm_services(workspace_id,connector_config_id,provider,source_entity,external_id,job_external_id,contact_id,lead_id,title,status,scheduled_at,completed_at,counts_as_service,value_amount,value_currency,value_basis)
SELECT j.workspace_id,j.connector_config_id,'jobber','job',j.jobber_id,j.jobber_id,c.id,l.id,coalesce(j.title,'Jobber service'),
CASE WHEN lower(coalesce(j.job_status,'')) IN ('cancelled','canceled','deleted') THEN 'cancelled' WHEN j.completed_at<=now() OR lower(coalesce(j.job_status,'')) IN ('complete','completed','closed','done','archived') THEN 'completed' WHEN j.start_at IS NOT NULL THEN 'scheduled' ELSE 'unknown' END,
j.start_at,CASE WHEN j.completed_at<=now() THEN j.completed_at WHEN lower(coalesce(j.job_status,'')) IN ('complete','completed','closed','done','archived') AND j.end_at<=now() THEN j.end_at END,
NOT EXISTS(SELECT 1 FROM jobber_visits v WHERE v.workspace_id=j.workspace_id AND v.connector_config_id=j.connector_config_id AND v.job_jobber_id=j.jobber_id),j.total_amount,j.currency,'job_total'
FROM jobber_jobs j LEFT JOIN jobber_crm_links cl ON cl.workspace_id=j.workspace_id AND cl.connector_config_id=j.connector_config_id AND cl.jobber_entity='client' AND cl.jobber_id=j.client_jobber_id AND cl.crm_entity='contact'
LEFT JOIN contacts c ON c.id=cl.crm_id AND c.workspace_id=j.workspace_id AND c.archived_at IS NULL
LEFT JOIN jobber_crm_links jl ON jl.workspace_id=j.workspace_id AND jl.connector_config_id=j.connector_config_id AND jl.jobber_entity='job' AND jl.jobber_id=j.jobber_id AND jl.crm_entity='lead'
LEFT JOIN leads l ON l.id=jl.crm_id AND l.workspace_id=j.workspace_id AND l.archived_at IS NULL;
--> statement-breakpoint
UPDATE leads l SET scheduled_at=(j.start_at),scheduled_source='jobber' FROM jobber_jobs j WHERE j.workspace_id=l.workspace_id AND j.connector_config_id::text=l.custom_fields->>'jobberConnectionId' AND j.jobber_id=coalesce(l.custom_fields->>'jobberPrimaryJobId',l.custom_fields->>'jobberJobId') AND j.start_at IS NOT NULL;
--> statement-breakpoint
UPDATE leads l SET scheduled_at=(candidate.value)::timestamptz,scheduled_source='legacy' FROM (
 SELECT DISTINCT ON(l.id) l.id,e.value FROM leads l CROSS JOIN LATERAL jsonb_each_text(l.custom_fields) e LEFT JOIN field_definitions f ON f.key=e.key AND (f.workspace_id=l.workspace_id OR f.workspace_id IS NULL) AND f.entity_type='lead'
 WHERE (lower(e.key) IN ('scheduled','scheduledat','scheduled_at','scheduled_date') OR lower(f.label)='scheduled') AND e.value ~ '^\d{4}-\d{2}-\d{2}' AND pg_input_is_valid(e.value,'timestamptz') ORDER BY l.id,e.key
) candidate WHERE l.id=candidate.id AND l.scheduled_at IS NULL;
--> statement-breakpoint
UPDATE leads l SET first_service_at=(SELECT min(coalesce(s.scheduled_at,s.completed_at)) FROM crm_services s WHERE s.workspace_id=l.workspace_id AND (s.contact_id=l.primary_contact_id OR s.lead_id=l.id) AND s.status='completed' AND s.counts_as_service),
 last_service_at=(SELECT max(coalesce(s.scheduled_at,s.completed_at)) FROM crm_services s WHERE s.workspace_id=l.workspace_id AND (s.contact_id=l.primary_contact_id OR s.lead_id=l.id) AND s.status='completed' AND s.counts_as_service),
 next_service_at=(SELECT min(s.scheduled_at) FROM crm_services s WHERE s.workspace_id=l.workspace_id AND (s.contact_id=l.primary_contact_id OR s.lead_id=l.id) AND s.status='scheduled' AND s.counts_as_service AND s.scheduled_at>now()),
 completed_service_count=(SELECT count(*) FROM crm_services s WHERE s.workspace_id=l.workspace_id AND (s.contact_id=l.primary_contact_id OR s.lead_id=l.id) AND s.status='completed' AND s.counts_as_service);
--> statement-breakpoint
UPDATE leads c SET origin_opportunity_id=(SELECT o.id FROM leads o WHERE o.workspace_id=c.workspace_id AND o.primary_contact_id=c.primary_contact_id AND o.record_kind='opportunity' AND coalesce(o.commercial_status,o.status)='won' AND o.archived_at IS NULL ORDER BY coalesce(o.commercial_closed_at,o.closed_at) NULLS LAST,o.created_at,o.id LIMIT 1) WHERE c.record_kind='customer' AND c.primary_contact_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE dashboards ADD COLUMN template_version integer NOT NULL DEFAULT 0;
