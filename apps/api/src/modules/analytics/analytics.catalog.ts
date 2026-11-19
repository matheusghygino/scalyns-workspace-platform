export type WidgetType = "kpi" | "line_chart" | "bar_chart" | "donut_chart" | "table";

export interface MetricDefinition { defaultWidget: WidgetType; dimensions?: string[]; format: "number" | "currency" | "percentage" | "decimal"; key: string; label: string; valueType: string }
export interface DatasetDefinition { connectorKey?: string; description: string; dimensions: string[]; key: string; label: string; metrics: MetricDefinition[]; sourceType: "internal" | "external" | "external_future"; status: "available" | "coming_soon" }

export const datasets: DatasetDefinition[] = [
  { key: "customer_portfolio", label: "Clientes e recorrência", description: "Clientes únicos, cadência e repetição observada; carteira não gera outra venda.", sourceType: "internal", status: "available", dimensions: ["status", "date", "customer"], metrics: [
    { key: "active_customers", label: "Clientes ativos", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "recurring_customers", label: "Clientes atendidos novamente no período", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "inactive_customers", label: "Clientes para reengajar", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "portfolio_by_status", label: "Carteira por situação", valueType: "number", format: "number", defaultWidget: "donut_chart", dimensions: ["status"] },
    { key: "new_customers_over_time", label: "Primeiros serviços por período", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "repeat_rate_30_days", label: "Retorno em 30 dias (coortes maduras)", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "repeat_cohorts", label: "Repetição em 30 dias por coorte", valueType: "percentage", format: "percentage", defaultWidget: "bar_chart", dimensions: ["date"] },
  ] },
  { key: "service_operations", label: "Histórico de serviços", description: "Visitas executadas, previsão e valores confirmados separados da venda comercial; datas/valores ausentes não são estimados.", sourceType: "internal", status: "available", dimensions: ["date", "customer", "status"], metrics: [
    { key: "completed_services", label: "Serviços realizados", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "services_over_time", label: "Agendados × realizados", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["date"] },
    { key: "service_value_over_time", label: "Valor confirmado de serviços por moeda", valueType: "currency", format: "currency", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "service_cadence", label: "Intervalo médio entre serviços (dias)", valueType: "decimal", format: "decimal", defaultWidget: "bar_chart", dimensions: ["customer"] },
    { key: "upcoming_services", label: "Próximos serviços — 30 dias", valueType: "number", format: "number", defaultWidget: "table", dimensions: ["date"] },
    { key: "service_funnel", label: "Chegada → agendamento → primeiro serviço", valueType: "number", format: "number", defaultWidget: "bar_chart" },
  ] },
  { key: "sales_overview", label: "Sales overview", description: "Core sales KPIs across CRM leads and revenue.", sourceType: "internal", status: "available", dimensions: ["created_date", "pipeline", "owner"], metrics: [
    { key: "total_leads", label: "New leads", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "reactivated_leads", label: "Reactivated leads (>90 days)", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "returning_customers", label: "Returning customers served", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "open_leads", label: "Open leads", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "won_leads", label: "Won leads", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "lost_leads", label: "Lost leads", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "win_rate", label: "Win rate", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "conversion_rate", label: "Win rate", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "cohort_conversion_rate", label: "Conversion of leads created", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "won_revenue", label: "Won revenue", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "open_pipeline_value", label: "Open pipeline value", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "average_ticket", label: "Average ticket", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "average_sales_cycle_days", label: "Average sales cycle (days)", valueType: "decimal", format: "decimal", defaultWidget: "kpi" },
    { key: "stale_open_leads", label: "Open leads without updates (14 days)", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "avg_leads_per_day", label: "Average leads per day", valueType: "number", format: "decimal", defaultWidget: "kpi" },
  ] },
  { key: "pipeline_performance", label: "Pipeline performance", description: "Pipeline stages, movement and performance metrics.", sourceType: "internal", status: "available", dimensions: ["created_date", "stage", "pipeline", "owner"], metrics: [
    { key: "leads_created_over_time", label: "Leads created over time", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["created_date"] },
    { key: "leads_by_stage", label: "Leads by stage", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["stage"] },
    { key: "won_lost_by_period", label: "Won/lost by period", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["created_date"] },
    { key: "won_revenue_by_period", label: "Won revenue by period", valueType: "currency", format: "currency", defaultWidget: "line_chart", dimensions: ["created_date"] },
    { key: "lost_reasons", label: "Lost reasons", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["reason"] },
    { key: "leads_by_owner", label: "Leads by owner", valueType: "number", format: "number", defaultWidget: "table", dimensions: ["owner"] },
    { key: "won_leads_by_owner", label: "Won leads by owner", valueType: "number", format: "number", defaultWidget: "table", dimensions: ["owner"] },
    { key: "won_value_by_owner", label: "Won value by owner", valueType: "currency", format: "currency", defaultWidget: "table", dimensions: ["owner"] },
    { key: "source_win_rates", label: "Win rate by source", valueType: "percentage", format: "percentage", defaultWidget: "table", dimensions: ["source"] },
  ] },
  { key: "lead_sources", label: "Lead sources", description: "Lead acquisition source performance.", sourceType: "internal", status: "available", dimensions: ["source", "created_date"], metrics: [{ key: "leads_by_source", label: "Leads by source", valueType: "number", format: "number", defaultWidget: "donut_chart", dimensions: ["source"] }] },
  { key: "acquisition_funnel", label: "Acquisition funnel", description: "Leads that arrived from each acquisition channel versus how many closed, matched to the CRM or recovered.", sourceType: "internal", status: "available", dimensions: ["source", "arrived_date"], metrics: [
    { key: "acquisition_leads_arrived", label: "Leads arrived", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "acquisition_leads_closed", label: "Leads closed", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "acquisition_match_rate", label: "Match rate", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "acquisition_closed_rate", label: "Closed rate", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "acquisition_by_source", label: "Arrivals by source", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["source"] },
  ] },
  { key: "activities_summary", label: "Activities summary", description: "Operational activity KPIs and breakdowns.", sourceType: "internal", status: "available", dimensions: ["status", "priority", "owner", "due_date", "completed_date"], metrics: [
    { key: "overdue_activities", label: "Overdue activities", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "completed_activities", label: "Completed activities", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "activities_by_status", label: "Activities by status", valueType: "number", format: "number", defaultWidget: "donut_chart", dimensions: ["status"] },
    { key: "activities_by_priority", label: "Activities by priority", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["priority"] },
    { key: "activities_by_owner", label: "Activities by owner", valueType: "number", format: "number", defaultWidget: "table", dimensions: ["owner"] },
    { key: "activities_completed_over_time", label: "Activities completed over time", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["completed_date"] },
  ] },
  { key: "contacts_summary", label: "Contacts summary", description: "People and organization growth metrics.", sourceType: "internal", status: "available", dimensions: ["created_date", "tag"], metrics: [
    { key: "contacts_created", label: "Contacts created", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "organizations_created", label: "Organizations created", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "contacts_by_tag", label: "Contacts by tag", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["tag"] },
  ] },
  { key: "company_overview", label: "Company overview", description: "Cross-module business overview.", sourceType: "internal", status: "available", dimensions: [], metrics: [{ key: "company_health", label: "Company health", valueType: "number", format: "number", defaultWidget: "table" }] },
  { key: "jobber_sales_funnel", label: "Jobber sales funnel", description: "Requests, first-job conversions and closed value synchronized from Jobber.", sourceType: "internal", connectorKey: "jobber", status: "available", dimensions: ["request_date", "won_date"], metrics: [
    { key: "jobber_requests_received", label: "Jobber requests", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "jobber_leads_won", label: "Jobber leads won", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "jobber_conversion_rate", label: "Jobber conversion rate", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "jobber_closed_value", label: "Jobber closed value", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "jobber_average_ticket", label: "Jobber average ticket", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "jobber_won_over_time", label: "Jobber wins over time", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["won_date"] },
  ] },
  { key: "jobber_recurring_revenue", label: "Jobber recurring services", description: "Customers, jobs and value explicitly classified as recurring by Jobber.", sourceType: "internal", connectorKey: "jobber", status: "available", dimensions: ["job_date"], metrics: [
    { key: "jobber_recurring_customers", label: "Recurring customers", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "jobber_recurring_jobs", label: "Recurring jobs", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "jobber_recurring_value", label: "Recurring job value", valueType: "currency", format: "currency", defaultWidget: "kpi" },
  ] },
  { key: "website_analytics_future", label: "Website analytics", description: "Website sessions, conversions and traffic sources.", sourceType: "external_future", connectorKey: "google_analytics", status: "coming_soon", dimensions: [], metrics: [] },
  { key: "google_ads", label: "Google Ads", description: "Campaign performance, ad spend, clicks, impressions and conversions from Google Ads.", sourceType: "external", connectorKey: "google_ads", status: "available", dimensions: ["date", "campaign", "device"], metrics: [
    { key: "cost", label: "Cost", valueType: "currency", format: "currency", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "clicks", label: "Clicks", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "impressions", label: "Impressions", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "conversions", label: "Conversions", valueType: "number", format: "decimal", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "ctr", label: "CTR", valueType: "number", format: "percentage", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "averageCpc", label: "Average CPC", valueType: "currency", format: "currency", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "costPerConversion", label: "Custo por conversão Google", valueType: "currency", format: "currency", defaultWidget: "bar_chart", dimensions: ["campaign"] },
  ] },
  { key: "meta_ads_future", label: "Meta Ads", description: "Future Meta Ads campaign performance connector.", sourceType: "external_future", connectorKey: "meta_ads", status: "coming_soon", dimensions: [], metrics: [] },
  { key: "csv_import_future", label: "CSV/JSON imports", description: "Future uploaded files and JSON source connector.", sourceType: "external_future", connectorKey: "csv_json", status: "coming_soon", dimensions: [], metrics: [] },
  { key: "external_database_future", label: "External database", description: "Future external database connector.", sourceType: "external_future", connectorKey: "external_database", status: "coming_soon", dimensions: [], metrics: [] },
];

export function googleAdsDatasetKey(configId: string) { return `google_ads_${configId}`; }
export function isGoogleAdsDatasetKey(key: string) { return key.startsWith("google_ads_"); }
export function findDataset(key: string) { return datasets.find((dataset) => dataset.key === key) ?? (isGoogleAdsDatasetKey(key) ? { ...datasets.find((dataset) => dataset.key === "google_ads")!, key } : undefined); }
export function findMetric(datasetKey: string, metricKey: string) { return findDataset(datasetKey)?.metrics.find((metric) => metric.key === metricKey); }
