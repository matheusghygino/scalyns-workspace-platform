export type WidgetType = "kpi" | "line_chart" | "bar_chart" | "donut_chart" | "table";

export interface MetricDefinition { defaultWidget: WidgetType; dimensions?: string[]; format: "number" | "currency" | "percentage" | "decimal"; key: string; label: string; valueType: string }
export interface DatasetDefinition { connectorKey?: string; description: string; dimensions: string[]; key: string; label: string; metrics: MetricDefinition[]; sourceType: "internal" | "external" | "external_future"; status: "available" | "coming_soon" }

export const datasets: DatasetDefinition[] = [
  { key: "sales_overview", label: "Sales overview", description: "Core sales KPIs across CRM leads and revenue.", sourceType: "internal", status: "available", dimensions: ["created_date", "pipeline", "owner"], metrics: [
    { key: "total_leads", label: "Total leads", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "won_leads", label: "Won leads", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "lost_leads", label: "Lost leads", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "conversion_rate", label: "Conversion rate", valueType: "percentage", format: "percentage", defaultWidget: "kpi" },
    { key: "won_revenue", label: "Won revenue", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "open_pipeline_value", label: "Open pipeline value", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "average_ticket", label: "Average ticket", valueType: "currency", format: "currency", defaultWidget: "kpi" },
    { key: "avg_leads_per_day", label: "Average leads per day", valueType: "number", format: "decimal", defaultWidget: "kpi" },
  ] },
  { key: "pipeline_performance", label: "Pipeline performance", description: "Pipeline stages, movement and performance metrics.", sourceType: "internal", status: "available", dimensions: ["created_date", "stage", "pipeline"], metrics: [
    { key: "leads_created_over_time", label: "Leads created over time", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["created_date"] },
    { key: "leads_by_stage", label: "Leads by stage", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["stage"] },
    { key: "won_lost_by_period", label: "Won/lost by period", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["created_date"] },
    { key: "won_revenue_by_period", label: "Won revenue by period", valueType: "currency", format: "currency", defaultWidget: "line_chart", dimensions: ["created_date"] },
  ] },
  { key: "lead_sources", label: "Lead sources", description: "Lead acquisition source performance.", sourceType: "internal", status: "available", dimensions: ["source", "created_date"], metrics: [{ key: "leads_by_source", label: "Leads by source", valueType: "number", format: "number", defaultWidget: "donut_chart", dimensions: ["source"] }] },
  { key: "activities_summary", label: "Activities summary", description: "Operational activity KPIs and breakdowns.", sourceType: "internal", status: "available", dimensions: ["status", "priority", "owner", "due_date"], metrics: [
    { key: "overdue_activities", label: "Overdue activities", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "completed_activities", label: "Completed activities", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "activities_by_status", label: "Activities by status", valueType: "number", format: "number", defaultWidget: "donut_chart", dimensions: ["status"] },
    { key: "activities_by_priority", label: "Activities by priority", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["priority"] },
    { key: "activities_by_owner", label: "Activities by owner", valueType: "number", format: "number", defaultWidget: "table", dimensions: ["owner"] },
  ] },
  { key: "contacts_summary", label: "Contacts summary", description: "People and organization growth metrics.", sourceType: "internal", status: "available", dimensions: ["created_date", "tag"], metrics: [
    { key: "contacts_created", label: "Contacts created", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "organizations_created", label: "Organizations created", valueType: "number", format: "number", defaultWidget: "kpi" },
    { key: "contacts_by_tag", label: "Contacts by tag", valueType: "number", format: "number", defaultWidget: "bar_chart", dimensions: ["tag"] },
  ] },
  { key: "company_overview", label: "Company overview", description: "Cross-module business overview.", sourceType: "internal", status: "available", dimensions: [], metrics: [{ key: "company_health", label: "Company health", valueType: "number", format: "number", defaultWidget: "table" }] },
  { key: "website_analytics_future", label: "Website analytics", description: "Website sessions, conversions and traffic sources.", sourceType: "external_future", connectorKey: "google_analytics", status: "coming_soon", dimensions: [], metrics: [] },
  { key: "google_ads", label: "Google Ads", description: "Campaign performance, ad spend, clicks, impressions and conversions from Google Ads.", sourceType: "external", connectorKey: "google_ads", status: "available", dimensions: ["date", "campaign", "device"], metrics: [
    { key: "cost", label: "Cost", valueType: "currency", format: "currency", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "clicks", label: "Clicks", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "impressions", label: "Impressions", valueType: "number", format: "number", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "conversions", label: "Conversions", valueType: "number", format: "decimal", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "ctr", label: "CTR", valueType: "number", format: "percentage", defaultWidget: "line_chart", dimensions: ["date"] },
    { key: "averageCpc", label: "Average CPC", valueType: "currency", format: "currency", defaultWidget: "line_chart", dimensions: ["date"] },
  ] },
  { key: "meta_ads_future", label: "Meta Ads", description: "Future Meta Ads campaign performance connector.", sourceType: "external_future", connectorKey: "meta_ads", status: "coming_soon", dimensions: [], metrics: [] },
  { key: "csv_import_future", label: "CSV/JSON imports", description: "Future uploaded files and JSON source connector.", sourceType: "external_future", connectorKey: "csv_json", status: "coming_soon", dimensions: [], metrics: [] },
  { key: "external_database_future", label: "External database", description: "Future external database connector.", sourceType: "external_future", connectorKey: "external_database", status: "coming_soon", dimensions: [], metrics: [] },
];

export function googleAdsDatasetKey(configId: string) { return `google_ads_${configId}`; }
export function isGoogleAdsDatasetKey(key: string) { return key.startsWith("google_ads_"); }
export function findDataset(key: string) { return datasets.find((dataset) => dataset.key === key) ?? (isGoogleAdsDatasetKey(key) ? { ...datasets.find((dataset) => dataset.key === "google_ads")!, key } : undefined); }
export function findMetric(datasetKey: string, metricKey: string) { return findDataset(datasetKey)?.metrics.find((metric) => metric.key === metricKey); }
