import type { DbClient } from "../client.js";
import { analyticsDatasets, analyticsDimensions, analyticsMetrics } from "../schema/index.js";

const datasets = [
  { key: "sales_overview", label: "Sales overview", description: "Core sales KPIs across CRM leads and revenue.", sourceType: "internal", status: "available" },
  { key: "pipeline_performance", label: "Pipeline performance", description: "Pipeline stages, movement and performance metrics.", sourceType: "internal", status: "available" },
  { key: "lead_sources", label: "Lead sources", description: "Lead acquisition source performance.", sourceType: "internal", status: "available" },
  { key: "activities_summary", label: "Activities summary", description: "Operational activity KPIs and breakdowns.", sourceType: "internal", status: "available" },
  { key: "contacts_summary", label: "Contacts summary", description: "People and organization growth metrics.", sourceType: "internal", status: "available" },
  { key: "company_overview", label: "Company overview", description: "Cross-module business overview.", sourceType: "internal", status: "available" },
  { key: "website_analytics_future", label: "Website analytics", description: "Website sessions, conversions and traffic sources.", sourceType: "external_future", connectorKey: "google_analytics", status: "coming_soon" },
  { key: "google_ads_future", label: "Google Ads", description: "Future Google Ads campaign performance connector.", sourceType: "external_future", connectorKey: "google_ads", status: "coming_soon" },
  { key: "meta_ads_future", label: "Meta Ads", description: "Future Meta Ads campaign performance connector.", sourceType: "external_future", connectorKey: "meta_ads", status: "coming_soon" },
  { key: "csv_import_future", label: "CSV/JSON imports", description: "Future uploaded files and JSON source connector.", sourceType: "external_future", connectorKey: "csv_json", status: "coming_soon" },
  { key: "external_database_future", label: "External database", description: "Future external database connector.", sourceType: "external_future", connectorKey: "external_database", status: "coming_soon" },
] as const;

const metrics = [
  ["sales_overview", "total_leads", "Total leads", "number", "count", "number"],
  ["sales_overview", "won_leads", "Won leads", "number", "count", "number"],
  ["sales_overview", "lost_leads", "Lost leads", "number", "count", "number"],
  ["sales_overview", "conversion_rate", "Conversion rate", "percentage", "derived", "percentage"],
  ["sales_overview", "won_revenue", "Won revenue", "currency", "sum", "currency"],
  ["sales_overview", "open_pipeline_value", "Open pipeline value", "currency", "sum", "currency"],
  ["sales_overview", "average_ticket", "Average ticket", "currency", "avg", "currency"],
  ["sales_overview", "avg_leads_per_day", "Average leads per day", "number", "avg", "decimal"],
  ["pipeline_performance", "leads_created_over_time", "Leads created over time", "number", "count", "number"],
  ["pipeline_performance", "leads_by_stage", "Leads by stage", "number", "count", "number"],
  ["pipeline_performance", "won_lost_by_period", "Won/lost by period", "number", "count", "number"],
  ["pipeline_performance", "won_revenue_by_period", "Won revenue by period", "currency", "sum", "currency"],
  ["lead_sources", "leads_by_source", "Leads by source", "number", "count", "number"],
  ["activities_summary", "overdue_activities", "Overdue activities", "number", "count", "number"],
  ["activities_summary", "completed_activities", "Completed activities", "number", "count", "number"],
  ["activities_summary", "activities_by_status", "Activities by status", "number", "count", "number"],
  ["activities_summary", "activities_by_priority", "Activities by priority", "number", "count", "number"],
  ["activities_summary", "activities_by_owner", "Activities by owner", "number", "count", "number"],
  ["contacts_summary", "contacts_created", "Contacts created", "number", "count", "number"],
  ["contacts_summary", "organizations_created", "Organizations created", "number", "count", "number"],
  ["contacts_summary", "contacts_by_tag", "Contacts by tag", "number", "count", "number"],
  ["company_overview", "company_health", "Company health", "number", "derived", "number"],
] as const;

const dimensions = [
  ["sales_overview", "created_date", "Created date", "date"],
  ["sales_overview", "pipeline", "Pipeline", "text"],
  ["sales_overview", "owner", "Owner", "text"],
  ["pipeline_performance", "created_date", "Created date", "date"],
  ["pipeline_performance", "stage", "Stage", "text"],
  ["pipeline_performance", "pipeline", "Pipeline", "text"],
  ["lead_sources", "source", "Source", "text"],
  ["lead_sources", "created_date", "Created date", "date"],
  ["activities_summary", "status", "Status", "text"],
  ["activities_summary", "priority", "Priority", "text"],
  ["activities_summary", "owner", "Owner", "text"],
  ["activities_summary", "due_date", "Due date", "date"],
  ["contacts_summary", "created_date", "Created date", "date"],
  ["contacts_summary", "tag", "Tag", "text"],
] as const;

export async function seedAnalyticsCatalog(db: DbClient): Promise<void> {
  await db.insert(analyticsDatasets).values(datasets.map((dataset) => ({ ...dataset, isSystem: true, isActive: true }))).onConflictDoNothing();
  await db.insert(analyticsMetrics).values(metrics.map(([datasetKey, key, label, valueType, aggregation, defaultFormat]) => ({ aggregation, datasetKey, defaultFormat, key, label, valueType }))).onConflictDoNothing();
  await db.insert(analyticsDimensions).values(dimensions.map(([datasetKey, key, label, dataType]) => ({ datasetKey, key, label, dataType }))).onConflictDoNothing();
}
