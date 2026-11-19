import { sql, type SQL } from "drizzle-orm";
import type { db } from "@scalyns/db";

import { badRequest } from "../../shared/http/errors.js";
import { activityVisibilityWhere, resolveActivityAccess } from "../../shared/rbac/activity-scope.js";
import { getVisibleMembershipIds } from "../../shared/rbac/contact-scope.js";
import type { AnalyticsScope } from "../../shared/rbac/analytics-scope.js";
import { cacheGet, cacheInvalidate, cacheKey, cacheSet } from "../../shared/cache.js";
import { findDataset, findMetric, isGoogleAdsDatasetKey } from "./analytics.catalog.js";
import type { AnalyticsQueryInput } from "./analytics.validators.js";
import { analyticsDatasets, connectorConfigs } from "@scalyns/db";
import { and, eq } from "drizzle-orm";
import { getConnectorConfig } from "../connectors/connector.service.js";
import { fetchGoogleAdsData, GOOGLE_ADS_METRICS_MAP } from "../connectors/providers/google-ads.provider.js";
import { fetchGa4Data, GA4_METRICS_MAP } from "../connectors/providers/google-analytics.provider.js";
import { leadAnalyticsVisibilityWhere } from "../pipelines/pipeline.repository.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { customerMetric } from "./customer.metrics.js";
import { acquisitionCycleMetric, cycleMetrics } from "./acquisition-cycle.metrics.js";
import { loadAcquisitionModel } from "../acquisition/acquisition-cycle.service.js";
import { acquisitionPolicyVersion } from "../acquisition/acquisition-cycle.model.js";
import { normalizeAnalyticsFilters } from "./analytics.period.js";
import { addCalendarDays, calendarDateInTimezone, startOfCalendarDay } from "../ai/ai.window.js";

type Actor = { membershipId: string; scope: AnalyticsScope; workspaceId: string };
type QueryResult = { columns: Array<{ key: string; type: string }>; dataset: string; meta: Record<string, unknown>; rows: Array<Record<string, unknown>> };

export async function runAnalyticsQuery(database: typeof db, input: AnalyticsQueryInput, actor: Actor, context?: { cycleModel?: Awaited<ReturnType<typeof loadAcquisitionModel>> }): Promise<QueryResult> {
  input = { ...input, filters: normalizeAnalyticsFilters(input.filters) };
  const dataset = findDataset(input.dataset);
  const metric = findMetric(input.dataset, input.metrics[0]!);
  if (!dataset) throw badRequest("unknown_dataset");
  if (dataset.status !== "available" && dataset.connectorKey !== "google_analytics") return { columns: [], dataset: dataset.key, meta: { status: dataset.status, sourceType: dataset.sourceType }, rows: [] };
  if (!metric) throw badRequest("unknown_metric");
  // Check before the result cache, so revocation never exposes a previously cached report.
  // Multiple Jobber connections remain unavailable until row-level reconciliation is migrated.
  if (dataset.connectorKey === "jobber") {
    const configurations = await database.select({ id: connectorConfigs.id }).from(connectorConfigs).where(and(eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.connectorKey, "jobber")));
    for (const configuration of configurations) await assertIntegrationUse(database, actor.workspaceId, configuration.id, "jobber.read", { historical: true });
  }

  if (dataset.connectorKey === "google_analytics" && dataset.sourceType === "external_future") {
    return runGa4Query(database, input, actor, dataset);
  }

  if (dataset.connectorKey === "google_ads") {
    return runGoogleAdsQuery(database, input, actor, dataset);
  }

  const cacheKeyStr = cacheKey(`analytics:${actor.workspaceId}:${actor.scope}`, { ...input, membershipId: actor.membershipId });
  const usesCycleModel = cycleMetrics.has(input.metrics[0]!) || input.metrics[0] === "company_health";
  const cached = context?.cycleModel || usesCycleModel ? undefined : cacheGet<QueryResult>(cacheKeyStr);
  if (cached) return cached;

  const filters = input.filters as Record<string, string | { from?: string; to?: string } | undefined>;
  const actualLeadScope = await leadAnalyticsVisibilityWhere(database, actor.workspaceId, actor.membershipId);
  // Commercial projections keep the sale's original pipeline; visibility follows the current CRM resource.
  const leadScope = sql`leads.id in (select leads.id from leads where ${actualLeadScope})`;
  const activityAccess = await resolveActivityAccess(database, actor.workspaceId, actor.membershipId);
  const activityScope = activityVisibilityWhere(activityAccess);
  const contactOwnerIds = await getVisibleMembershipIds(database, actor.workspaceId, actor.membershipId, actor.scope);
  const cycleModel = context?.cycleModel ?? (usesCycleModel ? await loadAcquisitionModel(database, actor.workspaceId, actualLeadScope, { timezone: typeof filters.timezone === "string" ? filters.timezone : undefined, includeUnmatched: actor.scope === "workspace" }) : undefined);
  const scopes = { activityScope, contactOwnerIds, leadScope, cycleModel };
  const rows = await executeMetric(database, input.metrics[0]!, input.dimensions[0], filters, actor.workspaceId, scopes, input.timeGrain, input.limit);

  let comparison: { period: { from: string; to: string }; rows: Array<Record<string, unknown>> } | undefined;
  if (input.comparePeriod && filters.period) {
    const currentPeriod = filters.period as { from?: string; to?: string; endExclusive?: boolean };
    if (currentPeriod.from && currentPeriod.to) {
      const prevPeriod = computePreviousPeriod(currentPeriod.from, currentPeriod.to, Boolean(currentPeriod.endExclusive), String(filters.timezone ?? "America/New_York"));
      const prevFilters = { ...filters, period: prevPeriod };
      const prevRows = await executeMetric(database, input.metrics[0]!, input.dimensions[0], prevFilters, actor.workspaceId, scopes, input.timeGrain, input.limit);
      comparison = { period: prevPeriod, rows: prevRows };
    }
  }

  const meta: Record<string, unknown> = { generatedAt: new Date().toISOString(), scope: actor.scope,
    ...(cycleModel && cycleMetrics.has(input.metrics[0]!) ? { countUnit: ["acquisition_leads_arrived", "acquisition_by_source", "acquisition_match_rate"].includes(input.metrics[0]!) ? "source_arrival" : "customer_acquisition_cycle", policyVersion: acquisitionPolicyVersion, timezone: cycleModel.timezone, effectivePeriod: filters.period, asOf: cycleModel.asOf.toISOString(), dateBasis: ["won_leads", "acquisition_leads_closed"].includes(input.metrics[0]!) ? "first_completed_cleaning" : "business_event", unknownDates: cycleModel.decisions.filter((decision) => decision.demand.visible && decision.reason === "unknown_date").length } : {}) };
  if (comparison) meta.comparison = comparison;

  const result: QueryResult = { columns: inferColumns(rows, input.dimensions[0], input.metrics[0]!), dataset: input.dataset, meta, rows };
  if (!usesCycleModel) cacheSet(cacheKeyStr, result, 15_000);
  return result;
}

function computePreviousPeriod(from: string, to: string, endExclusive = false, timezone = "America/New_York"): { from: string; to: string; endExclusive?: boolean } {
  const start = new Date(from);
  const end = new Date(to);
  const diff = end.getTime() - start.getTime();
  if (endExclusive) {
    const first = calendarDateInTimezone(start, timezone), last = calendarDateInTimezone(end, timezone);
    const days = Math.max(1, Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000));
    return { from: startOfCalendarDay(addCalendarDays(first, -days), timezone).toISOString(), to: from, endExclusive: true };
  }
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - diff);
  return { from: prevStart.toISOString(), to: prevEnd.toISOString() };
}

export function invalidateAnalyticsCache(workspaceId: string): void {
  cacheInvalidate(`analytics:${workspaceId}`);
}

type AnalyticsScopes = { activityScope: SQL; contactOwnerIds: string[] | null; leadScope: SQL; cycleModel?: Awaited<ReturnType<typeof loadAcquisitionModel>> };

async function executeMetric(database: typeof db, metric: string, _dimension: string | undefined, filters: Record<string, unknown>, workspaceId: string, scopes: AnalyticsScopes, timeGrain: string, limit: number) {
  if (scopes.cycleModel && cycleMetrics.has(metric)) return acquisitionCycleMetric(scopes.cycleModel, metric, filters, timeGrain, limit);
  const customerRows = await customerMetric(database, metric, workspaceId, scopes.leadScope, filters, timeGrain, limit);
  if (customerRows) return customerRows;
  const stock = { ...filters, period: undefined };
  const withStatus = (status: string, base: Record<string, unknown> = filters) => ({ ...base, status });
  if (metric === "total_leads") return scalar(database, "value", leadCountSql(scopes.leadScope, filters));
  if (metric === "open_leads") return scalar(database, "value", leadCountSql(scopes.leadScope, withStatus("open", stock)));
  if (metric === "won_leads") return scalar(database, "value", leadCountSql(scopes.leadScope, withStatus("won"), "closed_at"));
  if (metric === "lost_leads") return scalar(database, "value", leadCountSql(scopes.leadScope, withStatus("lost"), "closed_at"));
  if (metric === "open_pipeline_value") return grouped(database, "currency", leadValueRowsSql(scopes.leadScope, withStatus("open", stock), "sum"));
  if (metric === "won_revenue") return grouped(database, "currency", leadValueRowsSql(scopes.leadScope, withStatus("won"), "sum", "closed_at"));
  if (metric === "average_ticket") return grouped(database, "currency", leadValueRowsSql(scopes.leadScope, withStatus("won"), "avg", "closed_at"));
  if (metric === "conversion_rate" || metric === "win_rate") return closedWinRate(database, scopes.leadScope, filters);
  if (metric === "cohort_conversion_rate") return cohortConversionRate(database, scopes.leadScope, filters);
  if (metric === "average_sales_cycle_days") return salesCycleDays(database, scopes.leadScope, filters);
  if (metric === "avg_leads_per_day") return avgLeadsPerDay(database, scopes.leadScope, filters);
  if (metric === "leads_created_over_time") return grouped(database, "period", sql`select date_trunc(${timeGrain}, leads.created_at)::date::text as label, count(leads.id)::int as value from crm_commercial_leads leads where ${leadWhere(scopes.leadScope, filters)} group by label order by label limit ${limit}`);
  if (metric === "leads_by_stage") return grouped(database, "stage", sql`select ps.name as label, count(leads.id)::int as value from crm_commercial_leads leads inner join pipeline_stages ps on ps.id = leads.stage_id where ${leadWhere(scopes.leadScope, stock)} group by ps.name order by value desc limit ${limit}`);
  if (metric === "leads_by_source") return grouped(database, "source", sql`select coalesce(nullif(leads.source, ''), 'No source') as label, count(leads.id)::int as value from crm_commercial_leads leads where ${leadWhere(scopes.leadScope, filters)} group by label order by value desc limit ${limit}`);
  if (metric === "won_lost_by_period") return grouped(database, "period", sql`select date_trunc(${timeGrain}, leads.closed_at)::date::text as label, leads.status, count(leads.id)::int as value from crm_commercial_leads leads where ${leadWhere(scopes.leadScope, filters, "closed_at")} and leads.status in ('won','lost') and leads.closed_at is not null group by label, leads.status order by label limit ${limit}`);
  if (metric === "won_revenue_by_period") return grouped(database, "period", sql`select date_trunc(${timeGrain}, leads.closed_at)::date::text as label, leads.value_currency as currency, coalesce(sum(leads.value_amount::numeric),0)::numeric as value from crm_commercial_leads leads where ${leadWhere(scopes.leadScope, withStatus("won"), "closed_at")} and leads.closed_at is not null group by label, currency order by label limit ${limit}`);
  if (metric === "lost_reasons") return grouped(database, "reason", sql`select coalesce(nullif(leads.lost_reason, ''), 'No reason') as label, count(leads.id)::int as value from crm_commercial_leads leads where ${leadWhere(scopes.leadScope, withStatus("lost"), "closed_at")} group by label order by value desc limit ${limit}`);
  if (metric === "leads_by_owner") return grouped(database, "owner", sql`select coalesce(u.name, u.email, 'Unassigned') as label, count(leads.id)::int as value from crm_commercial_leads leads left join workspace_memberships wm on wm.id = leads.owner_membership_id left join users u on u.id = wm.user_id where ${leadWhere(scopes.leadScope, filters)} group by label order by value desc limit ${limit}`);
  if (metric === "won_leads_by_owner") return grouped(database, "owner", sql`select coalesce(u.name, u.email, 'Unassigned') as label, count(leads.id)::int as value from crm_commercial_leads leads left join workspace_memberships wm on wm.id = leads.owner_membership_id left join users u on u.id = wm.user_id where ${leadWhere(scopes.leadScope, withStatus("won"), "closed_at")} group by label order by value desc limit ${limit}`);
  if (metric === "won_value_by_owner") return grouped(database, "owner", sql`select coalesce(u.name, u.email, 'Unassigned') as label, leads.value_currency as currency, coalesce(sum(leads.value_amount::numeric),0)::numeric as value from crm_commercial_leads leads left join workspace_memberships wm on wm.id = leads.owner_membership_id left join users u on u.id = wm.user_id where ${leadWhere(scopes.leadScope, withStatus("won"), "closed_at")} group by label, currency order by value desc limit ${limit}`);
  if (metric === "stale_open_leads") return scalar(database, "value", sql`select count(*)::int as value from crm_commercial_leads leads where ${leadWhere(scopes.leadScope, withStatus("open", stock))} and leads.updated_at < now() - interval '14 days'`);
  if (metric === "source_win_rates") return grouped(database, "source", sql`select coalesce(nullif(leads.source, ''), 'No source') as label, count(*) filter (where leads.status = 'won')::int as won, count(*) filter (where leads.status in ('won','lost'))::int as closed, case when count(*) filter (where leads.status in ('won','lost')) > 0 then (count(*) filter (where leads.status = 'won'))::numeric / (count(*) filter (where leads.status in ('won','lost'))) else 0 end as value from crm_commercial_leads leads where ${leadWhere(scopes.leadScope, filters, "closed_at")} and leads.status in ('won','lost') group by label order by value desc limit ${limit}`);
  if (metric === "overdue_activities") return scalar(database, "value", sql`select count(*)::int as value from activities where ${activityWhere(scopes.activityScope, stock)} and activities.status <> 'completed' and activities.due_at < now()`);
  if (metric === "completed_activities") return scalar(database, "value", sql`select count(*)::int as value from activities where ${activityWhere(scopes.activityScope, withStatus("completed"), "completed_at")}`);
  if (metric === "activities_by_status") return grouped(database, "status", sql`select activities.status as label, count(*)::int as value from activities where ${activityWhere(scopes.activityScope, stock)} group by activities.status order by value desc limit ${limit}`);
  if (metric === "activities_by_priority") return grouped(database, "priority", sql`select activities.priority as label, count(*)::int as value from activities where ${activityWhere(scopes.activityScope, stock)} group by activities.priority order by value desc limit ${limit}`);
  if (metric === "activities_by_owner") return grouped(database, "owner", sql`select coalesce(u.name, u.email, 'Unassigned') as label, count(activities.id)::int as value from activities left join workspace_memberships wm on wm.id = activities.owner_membership_id left join users u on u.id = wm.user_id where ${activityWhere(scopes.activityScope, stock)} group by label order by value desc limit ${limit}`);
  if (metric === "activities_completed_over_time") return grouped(database, "period", sql`select date_trunc(${timeGrain}, activities.completed_at)::date::text as label, count(*)::int as value from activities where ${activityWhere(scopes.activityScope, withStatus("completed"), "completed_at")} and activities.completed_at is not null group by label order by label limit ${limit}`);
  if (metric === "contacts_created") return scalar(database, "value", sql`select count(*)::int as value from contacts where ${contactWhere(workspaceId, filters, scopes.contactOwnerIds)}`);
  if (metric === "organizations_created") return scalar(database, "value", sql`select count(*)::int as value from organizations where ${organizationWhere(workspaceId, filters, scopes.contactOwnerIds)}`);
  if (metric === "contacts_by_tag") return grouped(database, "tag", sql`select ct.tag as label, count(c.id)::int as value from contacts c inner join contact_tags ct on ct.contact_id = c.id where ${contactWhere(workspaceId, filters, scopes.contactOwnerIds)} group by ct.tag order by value desc limit ${limit}`);
  if (metric === "company_health") return companyOverview(database, workspaceId, filters, scopes);
  if (metric === "jobber_requests_received") return scalar(database, "value", sql`select count(*)::int as value from jobber_requests r where ${jobberRequestWhere(workspaceId, filters, "r")}`);
  if (metric === "jobber_leads_won") return scalar(database, "value", jobberWonSql(workspaceId, filters, "count", scopes.leadScope));
  if (metric === "jobber_conversion_rate") return jobberConversionRate(database, workspaceId, filters);
  if (metric === "jobber_closed_value") return scalar(database, "value", jobberWonSql(workspaceId, filters, "sum", scopes.leadScope));
  if (metric === "jobber_average_ticket") return scalar(database, "value", jobberWonSql(workspaceId, filters, "avg", scopes.leadScope));
  if (metric === "jobber_won_over_time") return grouped(database, "won_date", jobberWonTimeSeriesSql(workspaceId, filters, timeGrain, limit, scopes.leadScope));
  if (metric === "jobber_recurring_customers") return scalar(database, "value", sql`select count(distinct client_jobber_id)::int as value from jobber_jobs j where ${jobberRecurringWhere(workspaceId, filters, "j")}`);
  if (metric === "jobber_recurring_jobs") return scalar(database, "value", sql`select count(*)::int as value from jobber_jobs j where ${jobberRecurringWhere(workspaceId, filters, "j")}`);
  if (metric === "jobber_recurring_value") return scalar(database, "value", sql`select coalesce(sum(coalesce(total_amount, nullif(regexp_replace(total, '[^0-9.-]+', '', 'g'), '')::numeric)), 0)::numeric as value from jobber_jobs j where ${jobberRecurringWhere(workspaceId, filters, "j")}`);
  if (metric === "acquisition_leads_arrived") return scalar(database, "value", sql`select count(*)::int as value from acquisition_leads a where ${acquisitionWhere(workspaceId, filters, "a", "arrived_at")}`);
  if (metric === "acquisition_leads_closed") return scalar(database, "value", sql`select count(*)::int as value from acquisition_leads a where ${acquisitionWhere(workspaceId, { ...filters, status: "won" }, "a", "won_at")} and a.status = 'won'`);
  if (metric === "acquisition_match_rate") return acquisitionRate(database, workspaceId, filters, "matched");
  if (metric === "acquisition_closed_rate") return acquisitionRate(database, workspaceId, filters, "won");
  if (metric === "acquisition_by_source") return grouped(database, "source", sql`select a.source as label, count(*)::int as value from acquisition_leads a where ${acquisitionWhere(workspaceId, filters, "a", "arrived_at")} group by a.source order by value desc limit ${limit}`);
  throw badRequest("unsupported_metric");
}

function leadWhere(scope: SQL, filters: Record<string, unknown>, dateColumn: "closed_at" | "created_at" | null = "created_at") {
  return andSql([
    scope,
    textFilter("leads", "pipeline_id", filters.pipelineId),
    textFilter("leads", "stage_id", filters.stageId),
    textFilter("leads", "owner_membership_id", filters.ownerMembershipId),
    filters.status ? sql.raw(`leads.status = ${quote(String(filters.status))}`) : undefined,
    filters.source ? sql.raw(`coalesce(nullif(leads.source,''),'No source') = ${quote(String(filters.source))}`) : undefined,
    filters.tag ? sql.raw(`exists (select 1 from lead_tags lt where lt.lead_id = leads.id and lt.tag = ${quote(String(filters.tag))})`) : undefined,
    dateColumn ? dateFilter("leads", dateColumn, filters.period) : undefined,
  ]);
}

function activityWhere(scope: SQL, filters: Record<string, unknown>, dateColumn: "completed_at" | "due_at" | null = "due_at") {
  return andSql([
    scope,
    textFilter("activities", "owner_membership_id", filters.ownerMembershipId),
    filters.status ? sql.raw(`activities.status = ${quote(String(filters.status))}`) : undefined,
    filters.tag ? sql.raw(`exists (select 1 from activity_tag_links atl inner join activity_tags at on at.id = atl.tag_id where atl.activity_id = activities.id and at.name = ${quote(String(filters.tag))})`) : undefined,
    dateColumn ? dateFilter("activities", dateColumn, filters.period) : undefined,
  ]);
}

function contactWhere(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null, alias = "contacts") { return andSql([sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`), sql.raw(`${alias}.archived_at is null`), sql.raw(`${alias}.type = 'person'`), ownerIds ? sql.raw(`coalesce(${alias}.owner_membership_id, ${alias}.created_by_membership_id) in (${ownerIds.map(quote).join(",")})`) : undefined, filters.tag ? sql.raw(`exists (select 1 from contact_tags ct where ct.contact_id = ${alias}.id and ct.tag = ${quote(String(filters.tag))})`) : undefined, dateFilter(alias, "created_at", filters.period)]); }
function organizationWhere(workspaceId: string, filters: Record<string, unknown>, ownerIds: string[] | null, alias = "organizations") { return andSql([sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`), sql.raw(`${alias}.archived_at is null`), ownerIds ? sql.raw(`coalesce(${alias}.owner_membership_id, ${alias}.created_by_membership_id) in (${ownerIds.map(quote).join(",")})`) : undefined, dateFilter(alias, "created_at", filters.period)]); }
function jobberRequestWhere(workspaceId: string, filters: Record<string, unknown>, alias = "jobber_requests") { return andSql([sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`), dateFilter(alias, "jobber_created_at", filters.period)]); }
function jobberRecurringWhere(workspaceId: string, filters: Record<string, unknown>, alias = "jobber_jobs") { return andSql([
  sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`),
  sql.raw(`lower(coalesce(${alias}.job_status,'')) not in ('cancelled','canceled','deleted') and (lower(coalesce(${alias}.job_type,'')) in ('recurring','recurring_job') or exists (select 1 from jobber_crm_links jl join leads l on l.id=jl.crm_id and l.workspace_id=jl.workspace_id and l.archived_at is null where jl.workspace_id=${alias}.workspace_id and jl.connector_config_id=${alias}.connector_config_id and jl.jobber_entity='job' and jl.jobber_id=${alias}.jobber_id and jl.crm_entity='lead' and l.custom_fields->>'jobberRecurring'='true'))`),
  dateFilter(alias, "jobber_created_at", filters.period),
]); }
function dateFilter(alias: string, column: string, value: unknown) { const period = value as { from?: string; to?: string; endExclusive?: boolean } | undefined; if (!period) return undefined; const conditions = []; if (period.from) conditions.push(sql.raw(`${alias}.${column} >= ${quote(period.from)}`)); if (period.to) conditions.push(sql.raw(`${alias}.${column} ${period.endExclusive ? "<" : "<="} ${quote(period.to)}`)); return andSql(conditions); }
function acquisitionWhere(workspaceId: string, filters: Record<string, unknown>, alias: string, dateColumn: string) {
  return andSql([
    sql.raw(`${alias}.workspace_id = ${quote(workspaceId)}`),
    filters.source ? sql.raw(`${alias}.source = ${quote(String(filters.source))}`) : undefined,
    dateFilter(alias, dateColumn, filters.period),
  ]);
}
async function acquisitionRate(database: typeof db, workspaceId: string, filters: Record<string, unknown>, kind: "matched" | "won") {
  const result = await database.execute(sql`select count(*)::numeric as arrived, count(*) filter (where ${kind === "won" ? sql`status = 'won'` : sql`(crm_contact_id is not null or crm_lead_id is not null)`})::numeric as matched from acquisition_leads a where ${acquisitionWhere(workspaceId, filters, "a", "arrived_at")}`) as unknown as { rows: Array<{ arrived: string; matched: string }> };
  const arrived = Number(result.rows[0]?.arrived ?? 0);
  const matched = Number(result.rows[0]?.matched ?? 0);
  return [{ value: arrived ? matched / arrived : 0 }];
}
function textFilter(alias: string, column: string, value: unknown) { return value ? sql.raw(`${alias}.${column} = ${quote(String(value))}`) : undefined; }
function andSql(parts: Array<SQL | undefined>) { const filtered = parts.filter(Boolean) as SQL[]; return filtered.length ? sql.join(filtered, sql` and `) : sql`true`; }
function quote(value: string) { return `'${value.replace(/'/g, "''")}'`; }
function leadCountSql(scope: SQL, filters: Record<string, unknown>, dateColumn: "closed_at" | "created_at" | null = "created_at") { return sql`select count(*)::int as value from crm_commercial_leads leads where ${leadWhere(scope, filters, dateColumn)}`; }
function leadValueRowsSql(scope: SQL, filters: Record<string, unknown>, aggregation: "avg" | "sum", dateColumn: "closed_at" | "created_at" | null = "created_at") {
  const aggregate = aggregation === "sum" ? sql`coalesce(sum(leads.value_amount::numeric), 0)::numeric` : sql`coalesce(avg(leads.value_amount::numeric), 0)::numeric`;
  return sql`select coalesce(leads.value_currency, 'BRL') as label, ${aggregate} as value from crm_commercial_leads leads where ${leadWhere(scope, filters, dateColumn)} group by label order by value desc`;
}
async function scalar(database: typeof db, key: string, query: SQL) { const result = await database.execute(query) as unknown as { rows: Array<Record<string, unknown>> }; return [{ [key]: Number(result.rows[0]?.value ?? 0) }]; }
async function grouped(database: typeof db, _dimension: string, query: SQL) { const result = await database.execute(query) as unknown as { rows: Array<Record<string, unknown>> }; return result.rows.map((row) => ({ ...row, value: Number(row.value ?? 0) })); }
async function closedWinRate(database: typeof db, scope: SQL, filters: Record<string, unknown>) { const result = await database.execute(sql`select count(*) filter (where leads.status = 'won')::numeric as won, count(*) filter (where leads.status in ('won','lost'))::numeric as closed from crm_commercial_leads leads where ${leadWhere(scope, { ...filters, status: undefined }, "closed_at")} and leads.status in ('won','lost')`) as unknown as { rows: Array<{ won: string; closed: string }> }; const won = Number(result.rows[0]?.won ?? 0); const closed = Number(result.rows[0]?.closed ?? 0); return [{ value: closed ? won / closed : 0 }]; }
async function cohortConversionRate(database: typeof db, scope: SQL, filters: Record<string, unknown>) { const result = await database.execute(sql`select count(*) filter (where leads.status = 'won')::numeric as won, count(*)::numeric as created from crm_commercial_leads leads where ${leadWhere(scope, { ...filters, status: undefined })}`) as unknown as { rows: Array<{ won: string; created: string }> }; const won = Number(result.rows[0]?.won ?? 0); const created = Number(result.rows[0]?.created ?? 0); return [{ value: created ? won / created : 0 }]; }
async function salesCycleDays(database: typeof db, scope: SQL, filters: Record<string, unknown>) { const result = await database.execute(sql`select coalesce(avg(extract(epoch from (leads.closed_at - leads.created_at)) / 86400), 0)::numeric as value from crm_commercial_leads leads where ${leadWhere(scope, { ...filters, status: "won" }, "closed_at")} and leads.closed_at is not null`) as unknown as { rows: Array<{ value: string }> }; return [{ value: Number(result.rows[0]?.value ?? 0) }]; }
async function avgLeadsPerDay(database: typeof db, scope: SQL, filters: Record<string, unknown>) {
  const period = filters.period as { from?: string; to?: string } | undefined;
  const days = period?.from && period?.to ? Math.max(1, Math.ceil((new Date(period.to).getTime() - new Date(period.from).getTime()) / 86_400_000) + 1) : null;
  const result = await database.execute(days ? sql`select count(*)::numeric as total from crm_commercial_leads leads where ${leadWhere(scope, filters)}` : sql`select count(*)::numeric as total, greatest(1, count(distinct created_at::date))::numeric as days from crm_commercial_leads leads where ${leadWhere(scope, filters)}`) as unknown as { rows: Array<{ total: string; days?: string }> };
  const total = Number(result.rows[0]?.total ?? 0);
  const denominator = days ?? Number(result.rows[0]?.days ?? 1);
  return [{ value: denominator ? total / denominator : 0 }];
}
async function companyOverview(database: typeof db, workspaceId: string, filters: Record<string, unknown>, scopes: AnalyticsScopes) { const [leadsCount] = scopes.cycleModel ? acquisitionCycleMetric(scopes.cycleModel, "total_leads", filters, "day", 1) : await scalar(database, "value", leadCountSql(scopes.leadScope, filters)); const [activities] = await scalar(database, "value", sql`select count(*)::int as value from activities where ${activityWhere(scopes.activityScope, filters)}`); const [contactsCount] = await scalar(database, "value", sql`select count(*)::int as value from contacts where ${contactWhere(workspaceId, filters, scopes.contactOwnerIds)}`); return [{ label: "Leads", value: leadsCount?.value ?? 0 }, { label: "Activities", value: activities?.value ?? 0 }, { label: "Contacts", value: contactsCount?.value ?? 0 }]; }
async function jobberConversionRate(database: typeof db, workspaceId: string, filters: Record<string, unknown>) { const result = await database.execute(sql`select count(distinct r.id)::numeric as requests, count(distinct r.id) filter (where exists (select 1 from jobber_crm_links jl_job join leads l on l.id=jl_job.crm_id and l.workspace_id=r.workspace_id and l.status='won' and l.archived_at is null where jl_job.connector_config_id = r.connector_config_id and jl_job.jobber_entity = 'job' and jl_job.crm_entity = 'lead' and jl_job.crm_id = jl_request.crm_id))::numeric as won from jobber_requests r left join jobber_crm_links jl_request on jl_request.connector_config_id = r.connector_config_id and jl_request.jobber_entity = 'request' and jl_request.jobber_id = r.jobber_id and jl_request.crm_entity = 'lead' where ${jobberRequestWhere(workspaceId, filters, "r")}`) as unknown as { rows: Array<{ requests: string; won: string }> }; const requests = Number(result.rows[0]?.requests ?? 0); const won = Number(result.rows[0]?.won ?? 0); return [{ value: requests ? won / requests : 0 }]; }
function jobberWonWhere(workspaceId: string, filters: Record<string, unknown>, scope: SQL) {
  return sql`${leadWhere(scope, { ...filters, status: "won" }, "closed_at")} and leads.workspace_id=${workspaceId}
    and exists (select 1 from jobber_crm_links jl where jl.workspace_id=leads.workspace_id and jl.crm_entity='lead' and jl.crm_id=leads.id and jl.jobber_entity='job')`;
}
function jobberWonSql(workspaceId: string, filters: Record<string, unknown>, aggregation: "avg" | "count" | "sum", scope: SQL) {
  const value = aggregation === "count" ? sql`count(*)::int` : aggregation === "avg" ? sql`coalesce(avg(leads.value_amount),0)::numeric` : sql`coalesce(sum(leads.value_amount),0)::numeric`;
  return sql`select ${value} as value from crm_commercial_leads leads where ${jobberWonWhere(workspaceId, filters, scope)}`;
}
function jobberWonTimeSeriesSql(workspaceId: string, filters: Record<string, unknown>, grain: string, limit: number, scope: SQL) {
  return sql`select date_trunc(${grain},leads.closed_at)::date::text as label, count(*)::int as value from crm_commercial_leads leads
    where ${jobberWonWhere(workspaceId, filters, scope)} and leads.closed_at is not null group by label order by label limit ${limit}`;
}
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

  const metricKey = (input.metrics[0] === "costPerConversion" ? "cost" : input.metrics[0]) as keyof typeof GOOGLE_ADS_METRICS_MAP;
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

  const groups = new Map<string, { label: string; currency: string | null; cost: number; clicks: number; impressions: number; conversions: number }>();
  for (const row of result.rows) {
    const rawDate = String(row.date ?? "");
    let label = rawDate;
    if (input.dimensions.includes("campaign")) label = String(row.campaign ?? row.campaignId ?? "Campaign");
    else if (input.dimensions.includes("device")) label = String(row.device ?? "Unknown");
    else if (input.timeGrain === "month") label = rawDate.slice(0, 7);
    else if (input.timeGrain === "week" && rawDate) { const date = new Date(`${rawDate}T00:00:00Z`); date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7); label = date.toISOString().slice(0, 10); }
    const currency = typeof row.currency === "string" ? row.currency : null;
    const key = JSON.stringify([label, currency]); const current = groups.get(key) ?? { label, currency, cost: 0, clicks: 0, impressions: 0, conversions: 0 };
    for (const metric of ["cost", "clicks", "impressions", "conversions"] as const) current[metric] += Number(row[metric] ?? 0);
    groups.set(key, current);
  }
  const rows = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)).map((row) => ({ ...row, value: input.metrics[0] === "costPerConversion" ? row.conversions ? row.cost / row.conversions : null : metricKey === "ctr" ? row.impressions ? row.clicks / row.impressions : null : metricKey === "averageCpc" ? row.clicks ? row.cost / row.clicks : null : row[metricKey] }));

  return {
    columns: result.columns,
    dataset: dataset.key,
    meta: { generatedAt: new Date().toISOString(), sourceType: "external", connector: "google_ads", lastSyncedAt: config.lastSyncAt?.toISOString(), attribution: "Google conversion metrics; CRM campaign revenue requires explicit attribution" },
    rows,
  };
}
