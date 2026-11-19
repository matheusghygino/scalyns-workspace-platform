import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import type { ErpDashboardAnalytics, ErpDashboardDetails } from "@scalyns/erp-domain";

const databaseUrl = process.env.ERP_FINANCIAL_TEST_DATABASE_URL;
test("ERP analytical dashboard HTTP/PostgreSQL", { skip: databaseUrl ? false : "Run pnpm test:erp:analytics", timeout: 120_000 }, async (suite) => {
  const address = new URL(databaseUrl!);
  assert.ok(["localhost", "127.0.0.1"].includes(address.hostname));
  assert.equal(address.pathname, "/scalyns_erp_financial_test");
  process.env.DATABASE_URL = databaseUrl;
  const { db, pool, seedCore } = await import("@scalyns/db");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { createApiServer } = await import("../../server.js");
  const { loadApiEnv } = await import("../../shared/env.js");
  const server = createApiServer({ env: loadApiEnv({ DATABASE_URL: databaseUrl, NODE_ENV: "test", COOKIE_SECURE: "false", AUTH_RATE_LIMIT_MAX: "1000" }), logger: { info() {}, error(message, error) { console.error(message, error); } } });
  try {
    for (let attempt = 0; ; attempt++) {
      try { await pool.query("select 1"); break; } catch (error) { if (attempt >= 60) throw error; await new Promise((done) => setTimeout(done, 200)); }
    }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") });
    await seedCore();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const bound = server.address(); assert.ok(bound && typeof bound !== "string");
    const base = `http://127.0.0.1:${bound.port}`;
    let cookie = ""; let csrf = ""; let workspace = "";
    async function request<T>(path: string, options: { method?: string; body?: unknown; expected?: number; cookie?: string; workspace?: string } = {}) {
      const response = await fetch(`${base}${path}`, { method: options.method ?? "GET", headers: { "content-type": "application/json", cookie: options.cookie ?? cookie, "x-csrf-token": csrf, "x-workspace-id": options.workspace ?? workspace }, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(15_000) });
      const payload = await response.json() as T;
      assert.equal(response.status, options.expected ?? 200, `${path}: ${JSON.stringify(payload)}`);
      const next = response.headers.getSetCookie()[0]; if (next) cookie = next.split(";")[0]!;
      return payload;
    }
    await request("/erp/dashboard/analytics", { expected: 401 });
    const owner = await request<{ currentWorkspace: { id: string } }>("/auth/register-owner", { method: "POST", expected: 201, body: { email: "analytics@example.test", name: "Analytics owner", password: "analytics-test-password", workspaceName: "Analytics A" } });
    workspace = owner.currentWorkspace.id;
    csrf = (await request<{ csrfToken: string }>("/auth/csrf")).csrfToken;
    const foreign = (await request<{ workspace: { id: string } }>("/workspaces", { method: "POST", body: { name: "Foreign B" } })).workspace.id;
    const customer = randomUUID(); const foreignCustomer = randomUUID();
    await pool.query("insert into erp_customers(id, workspace_id, display_name) values ($1,$2,'Customer A'),($3,$4,'Foreign Customer')", [customer, workspace, foreignCustomer, foreign]);
    await pool.query("insert into erp_settings(workspace_id, default_currency) values ($1,'USD')", [workspace]);
    const asOf = new Date().toISOString().slice(0, 10);
    const shifted = (days: number) => new Date(Date.parse(asOf) + days * 86_400_000).toISOString().slice(0, 10);
    async function invoice(total: number, date: string, status = "issued", currency = "BRL", paid = 0, due: string | null = null, other = false, archived = false) {
      const id = randomUUID();
      await pool.query("insert into erp_invoices(id,workspace_id,customer_id,customer_name,number,status,total,subtotal,amount_paid,balance_due,currency,issue_date,issued_at,due_date,archived_at) values ($1,$2,$3,$4,$5,$6,$7,$7,$8,$7::numeric-$8::numeric,$9,$10,$10,$11,$12)", [id, other ? foreign : workspace, other ? foreignCustomer : customer, other ? "Foreign Customer" : "Customer A", `INV-${id}`, status, total, paid, currency, date, due, archived ? new Date() : null]);
      return id;
    }
    async function expense(total: number, date: string, status = "open", paid = 0, due: string | null = null, currency = "BRL") {
      const id = randomUUID();
      await pool.query("insert into erp_expenses(id,workspace_id,description,amount,amount_paid,balance_due,status,currency,issue_date,due_date) values ($1,$2,$3,$4,$5,$4::numeric-$5::numeric,$6,$7,$8,$9)", [id, workspace, `Expense ${id}`, total, paid, status, currency, date, due]);
      return id;
    }
    async function payment(invoiceId: string, value: number, date: string, status = "recorded", other = false) {
      await pool.query("insert into erp_payments(workspace_id,invoice_id,amount,payment_date,status) values ($1,$2,$3,$4,$5)", [other ? foreign : workspace, invoiceId, value, date, status]);
    }
    const first = await invoice(1000, "2026-01-01", "partially_paid", "BRL", 100, shifted(-1));
    const last = await invoice(500, "2026-01-31T23:59:59Z", "paid", "BRL", 500);
    const older = await invoice(200, "2025-12-31", "partially_paid", "BRL", 100, shifted(5));
    const previous = await invoice(300, "2025-12-01", "paid", "BRL", 300);
    await invoice(99999, "2026-01-10", "draft"); await invoice(88888, "2026-01-10", "void");
    await invoice(77777, "2026-01-10", "issued", "BRL", 0, null, false, true);
    await invoice(150, "2026-01-10", "issued", "USD");
    const otherInvoice = await invoice(900000, "2026-01-10", "issued", "BRL", 0, null, true);
    await invoice(800000, "2026-01-10", "issued", "EUR", 0, null, true);
    await payment(first, 100, "2026-01-10"); await payment(last, 500, "2026-01-31T23:59:59Z");
    await payment(older, 100, "2026-01-15"); await payment(previous, 300, "2025-12-15");
    await payment(first, 999, "2026-01-10", "void"); await payment(first, 999, "2026-01-10", "recorded", true);
    await expense(350, "2026-01-01", "partially_paid", 100, shifted(-1)); await expense(50, "2026-01-31", "paid", 50);
    await expense(100, "2025-12-15", "paid", 100); await expense(200, "2024-12-01", "open", 0, shifted(14));
    await expense(40, "2024-12-01"); await expense(99999, "2026-01-10", "draft"); await expense(99999, "2026-01-10", "canceled");
    await expense(75, "2026-01-10", "open", 0, null, "USD");
    for (const [total, status, date] of [[1500, "confirmed", "2026-01-10"], [300, "confirmed", "2025-12-10"], [99999, "draft", "2026-01-10"], [99999, "canceled", "2026-01-10"]] as const) {
      const id = randomUUID();
      await pool.query("insert into erp_orders(id, workspace_id, customer_id, number, total, status, created_at, confirmed_at) values ($1,$2,$3,$4,$5,$6,$7,$7)", [id, workspace, customer, id, total, status, date]);
      if (total === 1500) await pool.query("update erp_invoices set order_id=$1 where id=$2", [id, first]);
    }
    for (const status of ["accepted", "converted", "rejected", "sent", "draft", "canceled"]) {
      await pool.query("insert into erp_quotes(workspace_id,customer_id,number,total,status,created_at,accepted_at,rejected_at) values ($1,$2,$3,500,$4,'2026-01-10','2026-01-15','2026-01-16')", [workspace, customer, randomUUID(), status]);
    }
    const item = randomUUID(); const unpriced = randomUUID();
    await pool.query("insert into erp_items(id,workspace_id,name,track_inventory,reorder_point,cost_price) values ($1,$2,'Stock A',true,5,25),($3,$2,'No cost',true,null,null)", [item, workspace, unpriced]);
    await pool.query("insert into erp_inventory_balance(workspace_id,item_id,quantity) values ($1,$2,2)", [workspace, item]);
    await pool.query("insert into erp_items(workspace_id,name,item_type,track_inventory,cost_price) values ($1,'Service','service',true,500),($1,'USD stock','product',true,100)", [workspace]);
    await pool.query("update erp_items set currency='USD' where name='USD stock'");
    await pool.query("insert into erp_items(workspace_id,name,status,track_inventory,cost_price) values ($1,'Inactive','inactive',true,500)", [workspace]);
    await pool.query("insert into erp_inventory_movements(workspace_id,item_id,type,quantity,created_at) values ($1,$2,'entry',2,'2026-01-10')", [workspace, item]);
    for (const [invoiceId, name, quantity, total] of [[first, "Product A", 1, 600], [first, "Product B", 2, 400], [last, "Service A", 1, 500], [otherInvoice, "Foreign line", 1, 900000]] as const) {
      await pool.query("insert into erp_invoice_items(invoice_id,name,quantity,total) values ($1,$2,$3,$4)", [invoiceId, name, quantity, total]);
    }
    const query = "from=2026-01-01&to=2026-01-31&currency=BRL";
    const dashboard = async (params = query) => (await request<{ dashboard: ErpDashboardAnalytics }>(`/erp/dashboard/analytics?${params}`)).dashboard;
    await suite.test("period totals use business/payment dates, real receipts, valid states and exact prior window", async () => {
      const data = await dashboard();
      assert.equal(data.current.billed, "1500.00"); assert.equal(data.current.received, "700.00"); assert.equal(data.current.expenses, "400.00");
      assert.equal(data.current.operatingBalance, "1100.00"); assert.equal(data.current.averageInvoice, "750.00"); assert.equal(data.current.invoiceCount, 2);
      assert.equal(data.previous.billed, "500.00"); assert.equal(data.previous.received, "300.00"); assert.equal(data.previous.expenses, "100.00");
      assert.deepEqual(data.previousPeriod, { from: "2025-12-01", to: "2025-12-31" });
      assert.equal(data.trend.length, 31); assert.equal(data.trend.at(-1)!.billed, "500.00");
      assert.equal(data.trend.reduce((sum, row) => sum + Number(row.received), 0), 700);
    });
    await suite.test("current balances ignore the historical period and aging/commitments reconcile, including undated and partial debts", async () => {
      const data = await dashboard();
      assert.equal(data.snapshot.openReceivables, "1000.00"); assert.equal(data.snapshot.overdueReceivables, "900.00");
      assert.equal(data.snapshot.openPayables, "490.00"); assert.equal(data.snapshot.overduePayables, "250.00");
      assert.equal(data.snapshot.next30Receivables, "100.00"); assert.equal(data.snapshot.next30Payables, "200.00");
      assert.equal(data.aging.reduce((sum, row) => sum + Number(row.payables), 0), 490);
      assert.equal(data.aging.find((row) => row.bucket === "undated")!.payables, "40.00");
      assert.equal(data.commitments.reduce((sum, row) => sum + Number(row.receivables), 0), 100);
      assert.equal(data.snapshot.unbilledOrders, "800.00");
    });
    await suite.test("sales, rankings and inventory do not mix draft, inactive, service, currency or tenant data", async () => {
      const data = await dashboard();
      assert.equal(data.current.ordersConfirmed, "1500.00"); assert.equal(data.current.approvalRate, 66.67); assert.equal(data.current.quotesCreated, 6);
      assert.equal(data.snapshot.pendingQuotes, "500.00"); assert.equal(data.snapshot.inventoryValue, "50.00");
      assert.equal(data.snapshot.trackedItems, 2); assert.equal(data.snapshot.stockouts, 1); assert.equal(data.snapshot.lowStockCount, 1); assert.equal(data.snapshot.unpricedItems, 1);
      assert.deepEqual(data.topItems.map((row) => row.label), ["Product A", "Service A", "Product B"]);
      assert.equal(data.topCustomers[0]!.amount, "1500.00"); assert.equal(data.movements[0]!.count, 1);
      assert.ok(!data.currencies.includes("EUR"));
      assert.equal((await dashboard("from=2026-01-01&to=2026-01-31")).currency, "USD");
      assert.equal((await dashboard(query.replace("BRL", "USD"))).current.billed, "150.00");
    });
    await suite.test("KPI details reconcile with totals, paginate, filter overdue/stock and cannot expose foreign record ids", async () => {
      const page1 = await request<ErpDashboardDetails>(`/erp/dashboard/details?${query}&kind=invoices&limit=1`);
      const page2 = await request<ErpDashboardDetails>(`/erp/dashboard/details?${query}&kind=invoices&limit=1&page=2`);
      assert.equal(page1.total, 2); assert.notEqual(page1.rows[0]!.id, page2.rows[0]!.id);
      assert.equal(Number(page1.rows[0]!.amount) + Number(page2.rows[0]!.amount), 1500);
      const overdue = await request<ErpDashboardDetails>(`/erp/dashboard/details?${query}&kind=receivables&overdue=true`);
      assert.equal(overdue.total, 1); assert.equal(overdue.rows[0]!.balance, "900.00");
      assert.equal((await request<ErpDashboardDetails>(`/erp/dashboard/details?${query}&kind=inventory&stockRisk=out`)).total, 1);
      assert.equal((await request<ErpDashboardDetails>(`/erp/dashboard/details?${query}&kind=invoices&recordId=${otherInvoice}`)).total, 0);
    });
    await suite.test("empty periods are zero-filled, no decisions are null, and invalid filters are rejected", async () => {
      const empty = await dashboard("from=2023-01-01&to=2023-01-07&currency=BRL");
      assert.equal(empty.current.billed, "0.00"); assert.equal(empty.current.approvalRate, null); assert.equal(empty.trend.length, 7);
      assert.ok(empty.trend.every((row) => row.billed === "0.00")); assert.equal(empty.snapshot.openReceivables, "1000.00");
      await request("/erp/dashboard/analytics?from=2026-02-30&to=2026-03-01", { expected: 400 });
      await request(`/erp/dashboard/details?${query}&kind=invoices&limit=10000`, { expected: 400 });
    });
    await suite.test("category chart includes Other and reconciles with every expense, rather than truncating the total", async () => {
      for (let index = 0; index < 9; index++) {
        const category = randomUUID();
        await pool.query("insert into erp_expense_categories(id,workspace_id,name) values ($1,$2,$3)", [category, workspace, `Category ${index}`]);
        const id = await expense(1, "2026-01-10");
        await pool.query("update erp_expenses set category_id=$1, category_name=$2 where id=$3", [category, `Category ${index}`, id]);
      }
      const data = await dashboard();
      assert.equal(data.expenseCategories.length, 8); assert.ok(data.expenseCategories.some((row) => row.id === "other"));
      assert.equal(data.expenseCategories.reduce((sum, row) => sum + Number(row.amount), 0), Number(data.current.expenses));
    });
    await suite.test("financial permission is enforced on analytics and drilldowns, and tenant headers cannot elevate access", async () => {
      const ownerCookie = cookie;
      const { hashPassword } = await import("../../shared/auth/passwords.js");
      const user = randomUUID();
      await pool.query("insert into users(id,name,email,password_hash) values ($1,'Viewer','viewer@example.test',$2)", [user, await hashPassword("analytics-test-password")]);
      await pool.query("insert into workspace_memberships(workspace_id,user_id,role_id,visibility_scope) select $1,$2,id,'workspace' from roles where workspace_id=$1 and key='viewer'", [workspace, user]);
      await request("/auth/login", { method: "POST", body: { email: "viewer@example.test", password: "analytics-test-password" } });
      await request(`/erp/dashboard/analytics?${query}`, { expected: 403 });
      await request(`/erp/dashboard/details?${query}&kind=expenses`, { expected: 403 });
      await request(`/erp/dashboard/analytics?${query}`, { expected: 403, workspace: foreign });
      cookie = ownerCookie;
    });
  } finally {
    server.closeAllConnections();
    if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    await pool.end();
  }
});
