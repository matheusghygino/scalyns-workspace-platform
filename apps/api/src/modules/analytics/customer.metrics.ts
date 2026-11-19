import { sql, type SQL } from "drizzle-orm";
import type { db } from "@scalyns/db";

type Filters = Record<string, unknown>;
function period(column: SQL, filters: Filters) {
  const range = filters.period as { from?: string; to?: string; endExclusive?: boolean } | undefined;
  return sql`${range?.from ? sql`${column}>=${range.from}::timestamptz` : sql`true`} and ${range?.to ? range.endExclusive ? sql`${column}<${range.to}::timestamptz` : sql`${column}<=${range.to}::timestamptz` : sql`true`}`;
}
export async function customerMetric(database: typeof db, metric: string, workspaceId: string, scope: SQL, filters: Filters, grain: string, limit: number): Promise<Array<Record<string, unknown>> | null> {
  const leadFilters = sql`${scope} and leads.workspace_id=${workspaceId} and leads.archived_at is null
    ${filters.pipelineId ? sql`and leads.pipeline_id=${String(filters.pipelineId)}::uuid` : sql``}
    ${filters.ownerMembershipId ? sql`and leads.owner_membership_id=${String(filters.ownerMembershipId)}::uuid` : sql``}`;
  const serviceScope = sql`s.workspace_id=${workspaceId} and exists(select 1 from leads where ${leadFilters} and (leads.id=s.lead_id or leads.primary_contact_id=s.contact_id))`;
  const portfolio = sql`with portfolio as (
    select distinct on(coalesce(leads.primary_contact_id,leads.id)) leads.*,
      case when leads.status='lost' then 'lost' when p.purpose='reactivation' then 'inactive'
      when leads.custom_fields->>'lifecycleRecurring'='true' or leads.custom_fields->>'jobberRecurring'='true' then 'recurring'
      when st.key='follow_up' then 'follow_up' else 'active' end category
    from leads join pipelines p on p.id=leads.pipeline_id join pipeline_stages st on st.id=leads.stage_id
    where ${leadFilters} and (leads.record_kind='customer' or p.purpose='customers') and leads.status<>'archived'
    order by coalesce(leads.primary_contact_id,leads.id),leads.updated_at desc,leads.id
  )`;
  const cohorts = sql`with service_dates as (
    select s.contact_id,coalesce(s.occurred_at,s.completed_at,s.scheduled_at) at from crm_services s where ${serviceScope} and s.counts_as_service and s.status='completed' and s.contact_id is not null and coalesce(s.occurred_at,s.completed_at,s.scheduled_at)<=now()
  ), customer_dates as (
    select contact_id,(array_agg(at order by at))[1] first_at,(array_agg(at order by at))[2] second_at from service_dates group by contact_id
  ), eligible as (select * from customer_dates where first_at<=now()-interval '30 days' and ${period(sql`first_at`, filters)})`;
  let query: SQL | undefined;
  if (metric === "active_customers") query = sql`${portfolio} select count(*)::int value from portfolio where category not in ('lost','inactive')`;
  if (metric === "recurring_customers") query = sql`${portfolio} select count(*)::int value from portfolio where category='recurring'`;
  if (metric === "inactive_customers") query = sql`${portfolio} select count(*)::int value from portfolio where category='inactive'`;
  if (metric === "portfolio_by_status") query = sql`${portfolio} select category label,count(*)::int value from portfolio group by category order by value desc`;
  if (metric === "new_customers_over_time") query = sql`select date_trunc(${grain},first_at)::date::text label,count(*)::int value from (select s.contact_id,min(coalesce(s.occurred_at,s.completed_at,s.scheduled_at)) first_at from crm_services s where ${serviceScope} and s.counts_as_service and s.status='completed' and s.contact_id is not null group by s.contact_id) clients where ${period(sql`first_at`, filters)} group by label order by label limit ${limit}`;
  if (metric === "repeat_rate_30_days") query = sql`${cohorts} select count(*)::int eligible_customers,count(*) filter(where second_at<=first_at+interval '30 days')::int repeated_customers,case when count(*)>0 then count(*) filter(where second_at<=first_at+interval '30 days')::numeric/count(*) else null end value from eligible`;
  if (metric === "repeat_cohorts") query = sql`${cohorts} select date_trunc('month',first_at)::date::text label,count(*)::int eligible_customers,count(*) filter(where second_at<=first_at+interval '30 days')::numeric/count(*) value from eligible group by label order by label limit ${limit}`;
  if (metric === "completed_services") query = sql`select count(*)::int value,count(*) filter(where s.occurred_at is null and s.completed_at is null and s.scheduled_at is null)::int unknown_dates from crm_services s where ${serviceScope} and s.counts_as_service and s.status='completed' and ${period(sql`coalesce(s.occurred_at,s.completed_at,s.scheduled_at)`, filters)}`;
  if (metric === "services_over_time") query = sql`select date_trunc(${grain},at)::date::text label,series,count(*)::int value from (
    select s.scheduled_at at,'scheduled' series from crm_services s where ${serviceScope} and s.counts_as_service and s.status<>'cancelled' and ${period(sql`s.scheduled_at`, filters)}
    union all select coalesce(s.occurred_at,s.completed_at,s.scheduled_at),'completed' from crm_services s where ${serviceScope} and s.counts_as_service and s.status='completed' and ${period(sql`coalesce(s.occurred_at,s.completed_at,s.scheduled_at)`, filters)}
  ) occurrences where at is not null group by label,series order by label,series limit ${limit}`;
  if (metric === "service_value_over_time") query = sql`select date_trunc(${grain},coalesce(s.completed_at,s.scheduled_at))::date::text label,s.value_currency currency,sum(s.value_amount)::numeric value from crm_services s where ${serviceScope} and s.status='completed' and s.value_amount is not null and ${period(sql`coalesce(s.completed_at,s.scheduled_at)`, filters)} group by label,currency order by label,currency limit ${limit}`;
  if (metric === "service_cadence") query = sql`with days as (select distinct s.contact_id,coalesce(s.scheduled_at,s.completed_at)::date day from crm_services s where ${serviceScope} and s.status='completed' and s.counts_as_service and s.contact_id is not null and coalesce(s.scheduled_at,s.completed_at) is not null), intervals as (select contact_id,day-lag(day) over(partition by contact_id order by day) gap from days) select coalesce(c.full_name,'Customer') label,round(avg(gap),1)::numeric value,count(gap)::int intervals from intervals join contacts c on c.id=intervals.contact_id where gap>0 group by c.id,c.full_name order by value limit ${limit}`;
  if (metric === "upcoming_services") query = sql`select s.title label,c.full_name customer,s.scheduled_at scheduled_at,1::int value from crm_services s left join contacts c on c.id=s.contact_id and c.workspace_id=s.workspace_id where ${serviceScope} and s.counts_as_service and s.status='scheduled' and s.scheduled_at between now() and now()+interval '30 days' order by s.scheduled_at limit ${limit}`;
  if (metric === "service_funnel") query = sql`with cohort as(select leads.* from crm_commercial_leads leads where ${scope} and leads.workspace_id=${workspaceId} and ${period(sql`leads.created_at`, filters)} ${filters.pipelineId ? sql`and leads.pipeline_id=${String(filters.pipelineId)}::uuid` : sql``} ${filters.source ? sql`and leads.source=${String(filters.source)}` : sql``})
    select 'received' label,count(*)::int value from cohort union all select 'scheduled',count(*)::int from cohort where scheduled_at is not null union all select 'first_service',count(*)::int from cohort where exists(select 1 from crm_services s where s.workspace_id=cohort.workspace_id and s.lead_id=cohort.id and s.counts_as_service and s.status='completed')`;
  if (!query) return null;
  const result = await database.execute(query) as unknown as { rows: Array<Record<string, unknown>> };
  return result.rows.map((row) => ({ ...row, value: row.value === null ? null : Number(row.value ?? 0) }));
}
