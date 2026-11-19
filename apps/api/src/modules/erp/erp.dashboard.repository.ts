import { sql, type SQL } from "drizzle-orm";
import type { db } from "@scalyns/db";
import type { ErpDashboardAnalytics, ErpDashboardDetails, ErpPeriodMetrics } from "@scalyns/erp-domain";
import { dashboardPeriods, type ErpDashboardDetailsQuery, type ErpDashboardQuery } from "./erp.dashboard.validators.js";

const amount = (expression: SQL) => sql`round(coalesce(${expression}, 0)::numeric, 2)::text`;
const period = (column: SQL, from: string, to: string) => sql`${column} between ${from}::date and ${to}::date`;

/** Sources are tenant/currency scoped; line items are joined through scoped invoices. */
function sources(workspaceId: string, currency: string) {
  return sql`with
    invoices as (select *, (coalesce(issue_date, issued_at, created_at) at time zone 'UTC')::date as business_date
      from erp_invoices where workspace_id = ${workspaceId}::uuid and currency = ${currency} and archived_at is null),
    issued as (select * from invoices where status in ('issued', 'partially_paid', 'paid', 'overdue')),
    expenses as (select *, (coalesce(issue_date, created_at) at time zone 'UTC')::date as business_date
      from erp_expenses where workspace_id = ${workspaceId}::uuid and currency = ${currency} and archived_at is null and status in ('open', 'partially_paid', 'paid', 'overdue')),
    receipts as (select p.*, i.number, i.customer_name, (p.payment_date at time zone 'UTC')::date as business_date
      from erp_payments p join issued i on i.id = p.invoice_id
      where p.workspace_id = ${workspaceId}::uuid and p.status = 'recorded' and p.voided_at is null),
    orders as (select *, (created_at at time zone 'UTC')::date as business_date,
      (coalesce(confirmed_at, created_at) at time zone 'UTC')::date as confirmed_date
      from erp_orders where workspace_id = ${workspaceId}::uuid and currency = ${currency} and archived_at is null),
    quotes as (select *, (created_at at time zone 'UTC')::date as business_date
      from erp_quotes where workspace_id = ${workspaceId}::uuid and currency = ${currency} and archived_at is null),
    stock as (select i.*, coalesce(b.quantity, 0) as quantity
      from erp_items i left join erp_inventory_balance b on b.item_id = i.id and b.workspace_id = ${workspaceId}::uuid
      where i.workspace_id = ${workspaceId}::uuid and i.currency = ${currency} and i.archived_at is null and i.status = 'active' and i.item_type = 'product' and i.track_inventory = true),
    obligations as (
      select id, number as label, customer_name as party, 'receivable'::text as kind, status, business_date,
        (due_date at time zone 'UTC')::date as due, total as amount, balance_due as balance
        from issued where status in ('issued', 'partially_paid', 'overdue') and balance_due > 0
      union all
      select id, description, vendor_name, 'payable', status, business_date,
        (due_date at time zone 'UTC')::date, amount, balance_due
        from expenses where status in ('open', 'partially_paid', 'overdue') and balance_due > 0
    )`;
}

async function metadata(database: typeof db, workspaceId: string, requested?: string) {
  const result = await database.execute<{ currencies: string[]; default_currency: string | null }>(sql`
    select (select default_currency from erp_settings where workspace_id = ${workspaceId}::uuid limit 1) as default_currency,
    array(select distinct currency from (
      select currency from erp_invoices where workspace_id = ${workspaceId}::uuid and archived_at is null
      union select currency from erp_expenses where workspace_id = ${workspaceId}::uuid and archived_at is null
      union select currency from erp_orders where workspace_id = ${workspaceId}::uuid and archived_at is null
      union select currency from erp_quotes where workspace_id = ${workspaceId}::uuid and archived_at is null
      union select currency from erp_items where workspace_id = ${workspaceId}::uuid and archived_at is null
    ) c where currency ~ '^[A-Z]{3}$' order by currency) as currencies`);
  const row = result.rows[0]!;
  const defaultCurrency = /^[A-Z]{3}$/.test(row.default_currency ?? "") ? row.default_currency! : "BRL";
  return { currency: requested ?? defaultCurrency, currencies: [...new Set([defaultCurrency, ...row.currencies, ...(requested ? [requested] : [])])] };
}

export async function getErpDashboardAnalytics(database: typeof db, workspaceId: string, query: ErpDashboardQuery): Promise<ErpDashboardAnalytics> {
  return database.transaction(async (transaction) => {
    const tx = transaction as unknown as typeof db;
    const meta = await metadata(tx, workspaceId, query.currency);
    const base = sources(workspaceId, meta.currency);
    const { previous, grain } = dashboardPeriods(query);
    const asOf = new Date().toISOString().slice(0, 10);
    const windows = await tx.execute<{ name: string; metrics: ErpPeriodMetrics }>(sql`${base},
      windows(name, starts, ends) as (values ('current', ${query.from}::date, ${query.to}::date), ('previous', ${previous.from}::date, ${previous.to}::date))
      select w.name, jsonb_build_object(
        'billed', ${amount(sql`(select sum(total) from issued where business_date between w.starts and w.ends)`)},
        'received', ${amount(sql`(select sum(amount) from receipts where business_date between w.starts and w.ends)`)},
        'expenses', ${amount(sql`(select sum(amount) from expenses where business_date between w.starts and w.ends)`)},
        'operatingBalance', ${amount(sql`coalesce((select sum(total) from issued where business_date between w.starts and w.ends), 0) - coalesce((select sum(amount) from expenses where business_date between w.starts and w.ends), 0)`)},
        'averageInvoice', ${amount(sql`(select avg(total) from issued where business_date between w.starts and w.ends)`)},
        'invoiceCount', (select count(*)::int from issued where business_date between w.starts and w.ends),
        'paymentCount', (select count(*)::int from receipts where business_date between w.starts and w.ends),
        'expenseCount', (select count(*)::int from expenses where business_date between w.starts and w.ends),
        'activeCustomers', (select count(distinct customer_id)::int from issued where business_date between w.starts and w.ends),
        'ordersConfirmed', ${amount(sql`(select sum(total) from orders where status not in ('draft', 'canceled') and confirmed_date between w.starts and w.ends)`)},
        'orderCount', (select count(*)::int from orders where status not in ('draft', 'canceled') and confirmed_date between w.starts and w.ends),
        'quotesCreated', (select count(*)::int from quotes where business_date between w.starts and w.ends),
        'quotesAccepted', a.accepted, 'quotesRejected', a.rejected,
        'approvalRate', round(a.accepted * 100.0 / nullif(a.accepted + a.rejected, 0), 2)
      ) as metrics from windows w cross join lateral (
        select count(*) filter (where status in ('accepted', 'converted') and (coalesce(accepted_at, created_at) at time zone 'UTC')::date between w.starts and w.ends)::int as accepted,
          count(*) filter (where status = 'rejected' and (coalesce(rejected_at, created_at) at time zone 'UTC')::date between w.starts and w.ends)::int as rejected from quotes
      ) a`);
    const snapshot = await tx.execute<{ data: ErpDashboardAnalytics["snapshot"] }>(sql`${base}
      select jsonb_build_object(
        'openReceivables', ${amount(sql`(select sum(balance) from obligations where kind = 'receivable')`)},
        'overdueReceivables', ${amount(sql`(select sum(balance) from obligations where kind = 'receivable' and due < ${asOf}::date)`)},
        'receivableCount', (select count(*)::int from obligations where kind = 'receivable'),
        'overdueReceivableCount', (select count(*)::int from obligations where kind = 'receivable' and due < ${asOf}::date),
        'openPayables', ${amount(sql`(select sum(balance) from obligations where kind = 'payable')`)},
        'overduePayables', ${amount(sql`(select sum(balance) from obligations where kind = 'payable' and due < ${asOf}::date)`)},
        'payableCount', (select count(*)::int from obligations where kind = 'payable'),
        'overduePayableCount', (select count(*)::int from obligations where kind = 'payable' and due < ${asOf}::date),
        'next30Receivables', ${amount(sql`(select sum(balance) from obligations where kind = 'receivable' and due between ${asOf}::date and ${asOf}::date + 29)`)},
        'next30Payables', ${amount(sql`(select sum(balance) from obligations where kind = 'payable' and due between ${asOf}::date and ${asOf}::date + 29)`)},
        'unbilledOrders', ${amount(sql`(select sum(greatest(o.total - coalesce((select sum(i.total) from issued i where i.order_id = o.id), 0), 0)) from orders o where status in ('confirmed', 'in_progress', 'fulfilled', 'partially_invoiced'))`)},
        'openOrderCount', (select count(*)::int from orders where status in ('confirmed', 'in_progress', 'fulfilled', 'partially_invoiced')),
        'pendingQuotes', ${amount(sql`(select sum(total) from quotes where status = 'sent')`)},
        'pendingQuoteCount', (select count(*)::int from quotes where status = 'sent'),
        'inventoryValue', ${amount(sql`(select sum(quantity::numeric * cost_price) from stock where cost_price is not null)`)},
        'trackedItems', (select count(*)::int from stock),
        'stockouts', (select count(*)::int from stock where quantity <= 0),
        'lowStockCount', (select count(*)::int from stock where reorder_point is not null and quantity <= reorder_point),
        'unpricedItems', (select count(*)::int from stock where cost_price is null)
      ) as data`);
    const trend = await tx.execute<ErpDashboardAnalytics["trend"][number]>(sql`${base},
      events as (
        select business_date as day, total as billed, 0::numeric as received, 0::numeric as expenses from issued where ${period(sql`business_date`, query.from, query.to)}
        union all select business_date, 0, amount, 0 from receipts where ${period(sql`business_date`, query.from, query.to)}
        union all select business_date, 0, 0, amount from expenses where ${period(sql`business_date`, query.from, query.to)}
      ), totals as (select date_trunc(${grain}, day::timestamp)::date as bucket, sum(billed) as billed, sum(received) as received, sum(expenses) as expenses from events group by 1)
      select to_char(s.day, 'YYYY-MM-DD') as date, ${amount(sql`t.billed`)} as billed, ${amount(sql`t.received`)} as received, ${amount(sql`t.expenses`)} as expenses
      from generate_series(date_trunc(${grain}, ${query.from}::date::timestamp), date_trunc(${grain}, ${query.to}::date::timestamp), ${`1 ${grain}`}::interval) s(day)
      left join totals t on t.bucket = s.day::date order by s.day`);
    const breakdown = await tx.execute<{ data: Pick<ErpDashboardAnalytics, "aging" | "commitments" | "quotes" | "orders" | "topCustomers" | "topItems" | "expenseCategories" | "stockRisks" | "dueSoon" | "movements"> }>(sql`${base},
      aged as (select *, case when due is null then 'undated' when due >= ${asOf}::date then 'current'
        when ${asOf}::date - due <= 7 then '1-7' when ${asOf}::date - due <= 30 then '8-30'
        when ${asOf}::date - due <= 60 then '31-60' when ${asOf}::date - due <= 90 then '61-90' else '90+' end as bucket from obligations),
      buckets(bucket, position) as (values ('current',0),('1-7',1),('8-30',2),('31-60',3),('61-90',4),('90+',5),('undated',6)),
      weeks(starts, ends) as (values (0,6),(7,13),(14,20),(21,29))
      select jsonb_build_object(
        'aging', (select jsonb_agg(jsonb_build_object('bucket', b.bucket,
          'receivables', ${amount(sql`(select sum(balance) from aged where bucket = b.bucket and kind = 'receivable')`)},
          'payables', ${amount(sql`(select sum(balance) from aged where bucket = b.bucket and kind = 'payable')`)},
          'receivableCount', (select count(*) from aged where bucket = b.bucket and kind = 'receivable'),
          'payableCount', (select count(*) from aged where bucket = b.bucket and kind = 'payable')) order by b.position) from buckets b),
        'commitments', (select jsonb_agg(jsonb_build_object('from', to_char(${asOf}::date + w.starts, 'YYYY-MM-DD'), 'to', to_char(${asOf}::date + w.ends, 'YYYY-MM-DD'),
          'receivables', ${amount(sql`(select sum(balance) from obligations where kind = 'receivable' and due between ${asOf}::date + w.starts and ${asOf}::date + w.ends)`)},
          'payables', ${amount(sql`(select sum(balance) from obligations where kind = 'payable' and due between ${asOf}::date + w.starts and ${asOf}::date + w.ends)`)}) order by w.starts) from weeks w),
        'quotes', (select coalesce(jsonb_agg(r order by r.status), '[]'::jsonb) from (select status, count(*)::int as count, ${amount(sql`sum(total)`)} as amount from quotes where ${period(sql`business_date`, query.from, query.to)} group by status) r),
        'orders', (select coalesce(jsonb_agg(r order by r.status), '[]'::jsonb) from (select status, count(*)::int as count, ${amount(sql`sum(total)`)} as amount from orders where ${period(sql`business_date`, query.from, query.to)} group by status) r),
        'topCustomers', (select coalesce(jsonb_agg(to_jsonb(r) - 'sort_amount' order by r.sort_amount desc, r.id), '[]'::jsonb) from (
          select customer_id as id, coalesce(max(customer_name), '') as label, ${amount(sql`sum(total)`)} as amount, count(*)::int as count, sum(total) as sort_amount
          from issued where ${period(sql`business_date`, query.from, query.to)} group by customer_id order by sum(total) desc, customer_id limit 8) r),
        'topItems', (select coalesce(jsonb_agg(to_jsonb(r) - 'sort_amount' order by r.sort_amount desc, r.label), '[]'::jsonb) from (
          select l.item_id as id, l.name as label, ${amount(sql`sum(l.total)`)} as amount, sum(l.quantity)::text as quantity, sum(l.total) as sort_amount
          from erp_invoice_items l join issued i on i.id = l.invoice_id where ${period(sql`i.business_date`, query.from, query.to)}
          group by l.item_id, l.name order by sum(l.total) desc, l.name limit 8) r),
        'expenseCategories', (with totals as (
          select category_id::text as id, coalesce(max(category_name), '') as label, sum(amount) as value, count(*)::int as count,
            row_number() over (order by sum(amount) desc, category_id nulls last) as position
          from expenses where ${period(sql`business_date`, query.from, query.to)} group by category_id
        ) select coalesce(jsonb_agg(to_jsonb(r) - 'position' order by r.position), '[]'::jsonb) from (
          select id, label, ${amount(sql`value`)} as amount, count, position from totals where position <= 7
          union all select 'other', '', ${amount(sql`sum(value)`)}, sum(count)::int, 8 from totals where position > 7 having count(*) > 0
        ) r),
        'stockRisks', (select coalesce(jsonb_agg(r order by r.quantity, r.label), '[]'::jsonb) from (
          select id, name as label, sku, quantity, reorder_point as "reorderPoint", unit, cost_price as "costPrice" from stock
          where quantity <= 0 or reorder_point is not null and quantity <= reorder_point order by quantity, name limit 10) r),
        'dueSoon', (select coalesce(jsonb_agg(r order by r."dueDate", r.kind, r.id), '[]'::jsonb) from (
          select id, kind, label, party, to_char(due, 'YYYY-MM-DD') as "dueDate", ${amount(sql`balance`)} as amount
          from obligations where due <= ${asOf}::date + 29 order by due, kind, id limit 10) r),
        'movements', (select coalesce(jsonb_agg(r order by r.type), '[]'::jsonb) from (
          select m.type, count(*)::int as count from erp_inventory_movements m join stock s on s.id = m.item_id
          where m.workspace_id = ${workspaceId}::uuid and ${period(sql`(m.created_at at time zone 'UTC')::date`, query.from, query.to)} group by m.type) r)
      ) as data`);
    return {
      ...meta, workspaceId, generatedAt: new Date().toISOString(), asOf, period: { from: query.from, to: query.to }, previousPeriod: previous, grain,
      current: windows.rows.find((row) => row.name === "current")!.metrics,
      previous: windows.rows.find((row) => row.name === "previous")!.metrics,
      snapshot: snapshot.rows[0]!.data, trend: trend.rows, ...breakdown.rows[0]!.data,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function getErpDashboardDetails(database: typeof db, workspaceId: string, query: ErpDashboardDetailsQuery): Promise<ErpDashboardDetails> {
  const { currency } = await metadata(database, workspaceId, query.currency);
  const within = period(sql`business_date`, query.from, query.to);
  const selected: Record<ErpDashboardDetailsQuery["kind"], SQL> = {
    invoices: sql`select id, number as label, customer_name as party, status, business_date as date, (due_date at time zone 'UTC')::date as due, total as amount, balance_due as balance, null::int as quantity from issued where ${within}`,
    receipts: sql`select id, number as label, customer_name as party, status, business_date as date, null::date as due, amount, null::numeric as balance, null::int as quantity from receipts where ${within}`,
    expenses: sql`select id, description as label, vendor_name as party, status, business_date as date, (due_date at time zone 'UTC')::date as due, amount, balance_due as balance, null::int as quantity from expenses where ${within}`,
    orders: sql`select id, number as label, customer_name as party, status, confirmed_date as date, null::date as due, total as amount, null::numeric as balance, null::int as quantity from orders where status not in ('draft', 'canceled') and ${period(sql`confirmed_date`, query.from, query.to)}`,
    receivables: sql`select id, label, party, status, business_date as date, due, amount, balance, null::int as quantity from obligations where kind = 'receivable' and ${query.overdue === "true" ? sql`due < (now() at time zone 'UTC')::date` : sql`true`}`,
    payables: sql`select id, label, party, status, business_date as date, due, amount, balance, null::int as quantity from obligations where kind = 'payable' and ${query.overdue === "true" ? sql`due < (now() at time zone 'UTC')::date` : sql`true`}`,
    inventory: sql`select id, name as label, sku as party, case when quantity <= 0 then 'out_of_stock' when reorder_point is not null and quantity <= reorder_point then 'low_stock' else 'healthy' end as status, null::date as date, null::date as due, quantity::numeric * cost_price as amount, null::numeric as balance, quantity from stock
      where ${query.stockRisk === "out" ? sql`quantity <= 0` : query.stockRisk === "low" ? sql`reorder_point is not null and quantity <= reorder_point` : sql`true`}`,
  };
  const result = await database.execute<{ total: number; rows: ErpDashboardDetails["rows"] }>(sql`${sources(workspaceId, currency)}, selected as (${selected[query.kind]}), matching as (
    select * from selected where ${query.recordId ? sql`id = ${query.recordId}::uuid` : sql`true`})
    select (select count(*)::int from matching) as total,
      (select coalesce(jsonb_agg(r order by r.date desc nulls last, r.id), '[]'::jsonb) from (
        select id, label, party, status, to_char(date, 'YYYY-MM-DD') as date, to_char(due, 'YYYY-MM-DD') as "dueDate",
          case when amount is null then null else ${amount(sql`amount`)} end as amount,
          case when balance is null then null else ${amount(sql`balance`)} end as balance, quantity
        from matching order by date desc nulls last, id limit ${query.limit} offset ${(query.page - 1) * query.limit}) r) as rows`);
  return { ...result.rows[0]!, workspaceId, page: query.page, limit: query.limit, currency };
}
