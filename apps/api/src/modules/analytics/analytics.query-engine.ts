import { sql, type SQL } from "drizzle-orm";
import type { db } from "@scalyns/db";

import { badRequest } from "../../shared/http/errors.js";
import { getVisibleActivityOwnerIds } from "../../shared/rbac/activity-scope.js";
import { getVisibleMembershipIds } from "../../shared/rbac/contact-scope.js";
import { getVisibleLeadOwnerIds } from "../../shared/rbac/lead-scope.js";
import type { AnalyticsScope } from "../../shared/rbac/analytics-scope.js";
import { cacheGet, cacheInvalidate, cacheKey, cacheSet } from "../../shared/cache.js";
import { findDataset, findMetric, isGoogleAdsDatasetKey } from "./analytics.catalog.js";
import type { AnalyticsQueryInput } from "./analytics.validators.js";
import { analyticsDatasets, connectorConfigs } from "@scalyns/db";
import { and, eq } from "drizzle-orm";
import { getConnectorConfig } from "../connectors/connector.service.js";
import { fetchGoogleAdsData, GOOGLE_ADS_METRICS_MAP } from "../connectors/providers/google-ads.provider.js";
import { fetchGa4Data, GA4_METRICS_MAP } from "../connectors/providers/google-analytics.provider.js";

type Actor = { membershipId: string; scope: AnalyticsScope; workspaceId: string };
type QueryResult = { columns: Array<{ key: string; type: string }>; dataset: string; meta: Record<string, unknown>; rows: Array<Record<string, unknown>> };

export async function runAnalyticsQuery(database: typeof db, input: AnalyticsQueryInput, actor: Actor): Promise<QueryResult> {
  const dataset = findDataset(input.dataset);
  const metric = findMetric(input.dataset, input.metrics[0]!);
  if (!dataset) throw badRequest("unknown_dataset");
  if (dataset.status !== "available" && dataset.connectorKey !== "google_analytics") return { columns: [], dataset: dataset.key, meta: { status: dataset.status, sourceType: dataset.sourceType }, rows: [] };
  if (!metric) throw badRequest("unknown_metric");

  if (dataset.connectorKey === "google_analytics" && dataset.sourceType === "external_future") {
    return runGa4Query(database, input, actor, dataset);
  }

  if (dataset.connectorKey === "google_ads") {
    return runGoogleAdsQuery(database, input, actor, dataset);
  }

  const cacheKeyStr = cacheKey(`analytics:${actor.workspaceId}:${actor.scope}`, { ...input, membershipId: actor.membershipId });
  const cached = cacheGet<QueryResult>(cacheKeyStr);
  if (cached) return cached;

  const filters = input.filters as Record<string, string | { from?: string; to?: string } | undefined>;
  const leadOwnerIds = await getVisibleLeadOwnerIds(database, actor.workspaceId, actor.membershipId, actor.scope);
  const activityOwnerIds = await getVisibleActivityOwnerIds(database, actor.workspaceId, actor.membershipId, actor.scope);
  const contactOwnerIds = await getVisibleMembershipIds(database, actor.workspaceId, actor.membershipId, actor.scope);
  const rows = await executeMetric(database, input.metrics[0]!, input.dimensions[0], filters, actor.workspaceId, { activityOwnerIds, contactOwnerIds, leadOwnerIds }, input.timeGrain, input.limit);

  let comparison: { period: { from: string; to: string }; rows: Array<Record<string, unknown>> } | undefined;
  if (input.comparePeriod && filters.period) {
    const currentPeriod = filters.period as { from?: string; to?: string };
    if (currentPeriod.from && currentPeriod.to) {
      const prevPeriod = computePreviousPeriod(currentPeriod.from, currentPeriod.to);
      const prevFilters = { ...filters, period: prevPeriod };
      const prevRows = await executeMetric(database, input.metrics[0]!, input.dimensions[0], prevFilters, actor.workspaceId, { activityOwnerIds, contactOwnerIds, leadOwnerIds }, input.timeGrain, input.limit);
      comparison = { period: prevPeriod, rows: prevRows };
    }
  }

  const meta: Record<string, unknown> = { generatedAt: new Date().toISOString(), scope: actor.scope };
  if (comparison) meta.comparison = comparison;

  const result: QueryResult = { columns: inferColumns(rows, input.dimensions[0], input.metrics[0]!), dataset: input.dataset, meta, rows };
  cacheSet(cacheKeyStr, result, 15_000);
  return result;
}

function computePreviousPeriod(from: string, to: string): { from: string; to: string } {
  const start = new Date(from);
  const end = new Date(to);
  const diff = end.getTime() - start.getTime();
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - diff);
  return { from: prevStart.toISOString(), to: prevEnd.toISOString() };
}

export function invalidateAnalyticsCache(workspaceId: string): void {
  cacheInvalidate(`analytics:${workspaceId}`);
}

async function executeMetric(database: typeof db, metric: string, dimension: string | undefined, filters: Record<string, unknown>, workspaceId: string, ownerIds: { activityOwnerIds: string[] | null; contactOwnerIds: string[] | null; leadOwnerIds: string[] | null }, timeGrain: string, limit: number) {
  if (metric === "total_leads") return scalar(database, "value", leadCountSql(workspaceId, filters, ownerIds.leadOwnerIds));
  if (metric === "won_leads") return scalar(database, "value", leadCountSql(workspaceId, { ...filters, status: "won" }, ownerIds.leadOwnerIds));
  if (metric === "lost_leads") return scalar(database, "value", leadCountSql(workspaceId, { ...filters, status: "lost" }, ownerIds.leadOwnerIds));
  if (metric === "open_pipeline_value") return scalar(database, "value", leadValueSql(workspaceId, { ...filters, status: "open" }, ownerIds.leadOwnerIds));
  if (metric === "won_revenue") return scalar(database, "value", leadValueSql(workspaceId, { ...filters, status: "won" }, ownerIds.leadOwnerIds));
  if (metric === "average_ticket") return scalar(database, "value", sql`select coalesce(avg(value_amount::numeric), 0)::numeric as value from leads where ${leadWhere(workspaceId, { ...filters, status: "won" }, ownerIds.leadOwnerIds)}`);
  if (metric === "conversion_rate") return conversionRate(database, workspaceId, filters, ownerIds.leadOwnerIds);
  if (metric === "avg_leads_per_day") return avgLeadsPerDay(database, workspaceId, filters, ownerIds.leadOwnerIds);
  if (metric === "leads_created_over_time") return leadTimeSeries(database, workspaceId, filters, ownerIds.leadOwnerIds, timeGrain, limit);
  if (metric === "leads_by_stage") return grouped(database, "stage", sql`select ps.name as label, count(l.id)::int as value from leads l inner join pipeline_stages ps on ps.id = l.stage_id where ${leadWhere(workspaceId, filters, ownerIds.leadOwnerIds, "l")} group by ps.name order by value desc limit ${limit}`);
  if (metric === "leads_by_source") return grouped(database, "source", sql`select coalesce(nullif(l.source, ''), 'No source') as label, count(l.id)::int as value from leads l where ${leadWhere(workspaceId, filters, ownerIds.leadOwnerIds, "l")} group by label order by value desc limit ${limit}`);
  if (metric === "won_lost_by_period") return grouped(database, "period", sql`select date_trunc(${timeGrain}, l.closed_at)::date::text as label, l.status, count(l.id)::int as value from leads l where ${leadWhere(workspaceId, filters, ownerIds.leadOwnerIds, "l")} and l.status in ('won','lost') and l.closed_at is not null group by label, l.status order by label limit ${limit}`);
  if (metric === "won_revenue_by_period") return grouped(database, "period", sql`select date_trunc(${timeGrain}, l.closed_at)::date::text as label, coalesce(sum(l.value_amount::numeric),0)::numeric as value from leads l where ${leadWhere(workspaceId, { ...filters, status: "won" }, ownerIds.leadOwnerIds, "l")} and l.closed_at is not null group by label order by label limit ${limit}`);
  if (metric === "overdue_activities") return scalar(database, "value", sql`select count(*)::int as value from activities where ${activityWhere(workspaceId, filters, ownerIds.activityOwnerIds)} and status <> 'completed' and due_at < now()`);
  if (metric === "completed_activities") return scalar(database, "value", sql`select count(*)::int as value from activities where ${activityWhere(workspaceId, { ...filters, status: "completed" }, ownerIds.activityOwnerIds)}`);
  if (metric === "activities_by_status") return grouped(database, "status", sql`select status as label, count(*)::int as value from activities where ${activityWhere(workspaceId, filters, ownerIds.activityOwnerIds)} group by status order by value desc limit ${limit}`);
  if (metric === "activities_by_priority") return grouped(database, "priority", sql`select priority as label, count(*)::int as value from activities where ${activityWhere(workspaceId, filters, ownerIds.activityOwnerIds)} group by priority order by value desc limit ${limit}`);
  if (metric === "activities_by_owner") return grouped(database, "owner", sql`select coalesce(u.name, u.email, 'Unassigned') as label, count(a.id)::int as value from activities a left join workspace_memberships wm on wm.id = a.owner_membership_id left join users u on u.id = wm.user_id where ${activityWhere(workspaceId, filters, ownerIds.activityOwnerIds, "a")} group by label order by value desc limit ${limit}`);
  if (metric === "contacts_created") return scalar(database, "value", sql`select count(*)::int as value from contacts where ${contactWhere(workspaceId, filters, ownerIds.contactOwnerIds)}`);
  if (metric === "organizations_created") return scalar(database, "value", sql`select count(*)::int as value from organizations where ${organizationWhere(workspaceId, filters, ownerIds.contactOwnerIds)}`);
  if (metric === "contacts_by_tag") return grouped(database, "tag", sql`select ct.tag as label, count(c.id)::int as value from contacts c inner join contact_tags ct on ct.contact_id = c.id where ${contactWhere(workspaceId, filters, ownerIds.contactOwnerIds, "c")} group by ct.tag order by value desc limit ${limit}`);
  if (metric === "company_health") return companyOverview(database, workspaceId, filters, ownerIds);
  throw badRequest("unsupported_metric");
}

function leadWhere(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null, alias = "leads") { return andSql([sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`), sql.raw(`${alias}.archived_at is null`), ownerIds ? sql.raw(`${alias}.owner_membership_id in (${ownerIds.map(quote).join(",")})`) : undefined, textFilter(alias, "pipeline_id", filters.pipelineId), textFilter(alias, "stage_id", filters.stageId), textFilter(alias, "owner_membership_id", filters.ownerMembershipId), filters.status ? sql.raw(`${alias}.status = ${quote(String(filters.status))}`) : undefined, filters.source ? sql.raw(`coalesce(nullif(${alias}.source,''),'No source') = ${quote(String(filters.source))}`) : undefined, filters.tag ? sql.raw(`exists (select 1 from lead_tags lt where lt.lead_id = ${alias}.id and lt.tag = ${quote(String(filters.tag))})`) : undefined, dateFilter(alias, "created_at", filters.period)]); }
function activityWhere(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null, alias = "activities") { return andSql([sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`), sql.raw(`${alias}.archived_at is null`), ownerIds ? sql.raw(`${alias}.owner_membership_id in (${ownerIds.map(quote).join(",")})`) : undefined, textFilter(alias, "owner_membership_id", filters.ownerMembershipId), filters.status ? sql.raw(`${alias}.status = ${quote(String(filters.status))}`) : undefined, filters.tag ? sql.raw(`exists (select 1 from activity_tag_links atl inner join activity_tags at on at.id = atl.tag_id where atl.activity_id = ${alias}.id and at.name = ${quote(String(filters.tag))})`) : undefined, dateFilter(alias, "due_at", filters.period)]); }
function contactWhere(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null, alias = "contacts") { return andSql([sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`), sql.raw(`${alias}.archived_at is null`), sql.raw(`${alias}.type = 'person'`), ownerIds ? sql.raw(`coalesce(${alias}.owner_membership_id, ${alias}.created_by_membership_id) in (${ownerIds.map(quote).join(",")})`) : undefined, filters.tag ? sql.raw(`exists (select 1 from contact_tags ct where ct.contact_id = ${alias}.id and ct.tag = ${quote(String(filters.tag))})`) : undefined, dateFilter(alias, "created_at", filters.period)]); }
function organizationWhere(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null, alias = "organizations") { return andSql([sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`), sql.raw(`${alias}.archived_at is null`), ownerIds ? sql.raw(`coalesce(${alias}.owner_membership_id, ${alias}.created_by_membership_id) in (${ownerIds.map(quote).join(",")})`) : undefined, dateFilter(alias, "created_at", filters.period)]); }
function dateFilter(alias: string, column: string, value: unknown) { const period = value as { from?: string; to?: string } | undefined; if (!period) return undefined; const conditions = []; if (period.from) conditions.push(sql.raw(`${alias}.${column} >= ${quote(period.from)}`)); if (period.to) conditions.push(sql.raw(`${alias}.${column} <= ${quote(period.to)}`)); return andSql(conditions); }
function textFilter(alias: string, column: string, value: unknown) { return value ? sql.raw(`${alias}.${column} = ${quote(String(value))}`) : undefined; }
function andSql(parts: Array<SQL | undefined>) { const filtered = parts.filter(Boolean) as SQL[]; return filtered.length ? sql.join(filtered, sql` and `) : sql`true`; }
function quote(value: string) { return `'${value.replace(/'/g, "''")}'`; }
function leadCountSql(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null) { return sql`select count(*)::int as value from leads where ${leadWhere(workspaceId, filters, ownerIds)}`; }
function leadValueSql(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null) { return sql`select coalesce(sum(value_amount::numeric), 0)::numeric as value from leads where ${leadWhere(workspaceId, filters, ownerIds)}`; }
async function scalar(database: typeof db, key: string, query: SQL) { const result = await database.execute(query) as unknown as { rows: Array<Record<string, unknown>> }; return [{ [key]: Number(result.rows[0]?.value ?? 0) }]; }
async function grouped(database: typeof db, _dimension: string, query: SQL) { const result = await database.execute(query) as unknown as { rows: Array<Record<string, unknown>> }; return result.rows.map((row) => ({ ...row, value: Number(row.value ?? 0) })); }
async function conversionRate(database: typeof db, workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null) { const result = await database.execute(sql`select count(*) filter (where status = 'won')::numeric as won, count(*) filter (where status in ('won','lost'))::numeric as closed from leads where ${leadWhere(workspaceId, filters, ownerIds)}`) as unknown as { rows: Array<{ won: string; closed: string }> }; const won = Number(result.rows[0]?.won ?? 0); const closed = Number(result.rows[0]?.closed ?? 0); return [{ value: closed ? won / closed : 0 }]; }
async function avgLeadsPerDay(database: typeof db, workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null) { const result = await database.execute(sql`select count(*)::numeric as total, greatest(1, count(distinct created_at::date))::numeric as days from leads where ${leadWhere(workspaceId, filters, ownerIds)}`) as unknown as { rows: Array<{ total: string; days: string }> }; return [{ value: Number(result.rows[0]?.total ?? 0) / Number(result.rows[0]?.days ?? 1) }]; }
async function leadTimeSeries(database: typeof db, workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null, grain: string, limit: number) { return grouped(database, "period", sql`select date_trunc(${grain}, l.created_at)::date::text as label, count(l.id)::int as value from leads l where ${leadWhere(workspaceId, filters, ownerIds, "l")} group by label order by label limit ${limit}`); }
async function companyOverview(database: typeof db, workspaceId: string, filters: Record<string, unknown>, ownerIds: { activityOwnerIds: string[] | null; contactOwnerIds: string[] | null; leadOwnerIds: string[] | null }) { const [leads] = await scalar(database, "value", leadCountSql(workspaceId, filters, ownerIds.leadOwnerIds)); const [activities] = await scalar(database, "value", sql`select count(*)::int as value from activities where ${activityWhere(workspaceId, filters, ownerIds.activityOwnerIds)}`); const [contacts] = await scalar(database, "value", sql`select count(*)::int as value from contacts where ${contactWhere(workspaceId, filters, ownerIds.contactOwnerIds)}`); return [{ label: "Leads", value: leads?.value ?? 0 }, { label: "Activities", value: activities?.value ?? 0 }, { label: "Contacts", value: contacts?.value ?? 0 }]; }
function inferColumns(rows: Array<Record<string, unknown>>, dimension: string | undefined, metric: string) { const keys = rows[0] ? Object.keys(rows[0]) : [dimension ?? "label", metric === "company_health" ? "value" : "value"]; return keys.map((key) => ({ key, type: key === "value" ? "number" : "text" })); }

async function runGa4Query(database: typeof db, input: AnalyticsQueryInput, actor: Actor, dataset: { key: string }) {
  const filters = input.filters as Record<string, string | { from?: string; to?: string } | undefined>;
  const period = filters.period as { from?: string; to?: string } | undefined;
  const startDate = period?.from ? new Date(period.from).toISOString().slice(0, 10) : "30daysAgo";
  const endDate = period?.to ? new Date(period.to).toISOString().slice(0, 10) : "today";

  const dbDataset = await database.select().from(analyticsDatasets).where(eq(analyticsDatasets.key, dataset.key)).limit(1);
  if (!dbDataset[0]) return { columns: [], dataset: dataset.key, meta: { status: "not_found" }, rows: [] };

  const configId = dbDataset[0].config as Record<string, unknown> | undefined;
  const connectorConfigId = configId?.connectorConfigId as string | undefined;
  if (!connectorConfigId) return { columns: [], dataset: dataset.key, meta: { status: "no_connector_config" }, rows: [] };

  const config = await getConnectorConfig(database, actor.workspaceId, connectorConfigId).catch(() => null);
  if (!config || config.status !== "connected") return { columns: [], dataset: dataset.key, meta: { status: "connector_not_connected" }, rows: [] };

  const propertyId = String(config.config?.propertyId ?? "");
  if (!propertyId) return { columns: [], dataset: dataset.key, meta: { status: "no_property_id" }, rows: [] };

  const ga4Metric = Object.values(GA4_METRICS_MAP).find((m) => m.key === input.metrics[0]);
  if (!ga4Metric) return { columns: [], dataset: dataset.key, meta: { status: "unsupported_metric" }, rows: [] };

  const ga4Dimensions = input.dimensions.length > 0 ? input.dimensions : ["date"];

  const result = await fetchGa4Data(database, {
    connectorConfigId: config.id,
    workspaceId: actor.workspaceId,
    propertyId,
    metrics: [ga4Metric.key],
    dimensions: ga4Dimensions,
    startDate,
    endDate,
  });

  const formattedRows = result.rows.map((row) => ({
    ...row,
    label: row.date ?? row.source ?? row.campaign ?? row.medium ?? "-",
    value: Number(row[ga4Metric.key] ?? 0),
  }));

  return {
    columns: result.columns,
    dataset: dataset.key,
    meta: { generatedAt: new Date().toISOString(), sourceType: "external", connector: "google_analytics" },
    rows: formattedRows,
  };
}

async function runGoogleAdsQuery(database: typeof db, input: AnalyticsQueryInput, actor: Actor, dataset: { key: string }) {
  const filters = input.filters as Record<string, string | { from?: string; to?: string } | undefined>;
  const period = filters.period as { from?: string; to?: string } | undefined;
  const startDate = period?.from ? new Date(period.from).toISOString().slice(0, 10) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const endDate = period?.to ? new Date(period.to).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);

  const configId = isGoogleAdsDatasetKey(dataset.key) ? dataset.key.slice("google_ads_".length) : undefined;
  const whereParts = [eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.connectorKey, "google_ads"), eq(connectorConfigs.status, "connected")];
  if (configId) whereParts.push(eq(connectorConfigs.id, configId));
  const configRows = await database
    .select()
    .from(connectorConfigs)
    .where(and(...whereParts))
    .limit(1);
  const config = configRows[0];
  if (!config) return { columns: [], dataset: dataset.key, meta: { status: "connector_not_connected" }, rows: [] };

  const customerId = String(config.config?.customerId ?? "");
  const managerId = config.config?.managerId ? String(config.config.managerId) : undefined;
  if (!customerId) return { columns: [], dataset: dataset.key, meta: { status: "no_customer_id" }, rows: [] };

  const metricKey = input.metrics[0] as keyof typeof GOOGLE_ADS_METRICS_MAP;
  if (!GOOGLE_ADS_METRICS_MAP[metricKey]) return { columns: [], dataset: dataset.key, meta: { status: "unsupported_metric" }, rows: [] };

  const result = await fetchGoogleAdsData(database, {
    connectorConfigId: config.id,
    customerId,
    dimensions: input.dimensions.length > 0 ? input.dimensions : ["date"],
    endDate,
    managerId,
    metric: metricKey,
    startDate,
    workspaceId: actor.workspaceId,
  });

  return {
    columns: result.columns,
    dataset: dataset.key,
    meta: { generatedAt: new Date().toISOString(), sourceType: "external", connector: "google_ads" },
    rows: result.rows,
  };
}
