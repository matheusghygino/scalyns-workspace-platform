import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";

interface Document {
  id: string; number: string; status: string; subtotal: string; discountTotal: string; taxTotal: string; total: string;
  amountPaid: string; balanceDue: string; notes: string | null; currency: string;
  lines: Array<{ id: string; name: string; subtotal: string; total: string }>;
  payments: Array<{ id: string; amount: string; status: string }>;
}
interface Expense { id: string; amount: string; amountPaid: string; balanceDue: string; status: string; currency: string; paymentMethod: string | null; referenceNumber: string | null; paidAt: string | null; notes: string | null; }
interface Body { error?: string; message?: string; currentWorkspace?: { id: string }; workspace?: { id: string }; csrfToken?: string; customer?: { id: string }; item?: { id: string }; quote?: Document; order?: Document; invoice?: Document; expense?: Expense; counts?: { open: number }; dashboard?: { overduePayables: number; overdueReceivables: number }; }

const databaseUrl = process.env.ERP_FINANCIAL_TEST_DATABASE_URL;

test("ERP financial HTTP/PostgreSQL invariants", { skip: databaseUrl ? false : "Run pnpm test:erp:financial for isolated database coverage", timeout: 120_000 }, async (context) => {
  const address = new URL(databaseUrl!);
  assert.ok(["localhost", "127.0.0.1"].includes(address.hostname));
  assert.equal(address.pathname, "/scalyns_erp_financial_test");
  process.env.DATABASE_URL = databaseUrl;
  const { db, pool, seedCore } = await import("@scalyns/db");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { createApiServer } = await import("../../server.js");
  const { loadApiEnv } = await import("../../shared/env.js");
  const env = loadApiEnv({ DATABASE_URL: databaseUrl, NODE_ENV: "test", COOKIE_SECURE: "false", SESSION_COOKIE_NAME: "scalyns.erp.sid", CSRF_SECRET: "erp-financial-test-secret", AUTH_RATE_LIMIT_MAX: "1000", PRIVATE_FILE_DIR: tmpdir(), EMAIL_ASSET_DIR: tmpdir() });
  const server = createApiServer({ env, logger: { info() {}, error() {} } });
  try {
    for (let attempt = 0; ; attempt++) {
      try { await pool.query("select 1"); break; }
      catch (error) { if (attempt >= 60) throw error; await new Promise((done) => setTimeout(done, 200)); }
    }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") });
    await seedCore();
    assert.equal((await pool.query("select count(*)::int as count from workspaces")).rows[0].count, 0);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const bound = server.address();
    assert.ok(bound && typeof bound !== "string");
    const base = `http://127.0.0.1:${bound.port}`;
    let cookie = "";
    let csrf = "";
    let workspaceId = "";

    async function request(path: string, options: { method?: string; body?: unknown; expected?: number | number[]; workspace?: string } = {}) {
      const { method = "GET", body, expected = 200, workspace = workspaceId } = options;
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (cookie) headers.cookie = cookie;
      if (workspace) headers["x-workspace-id"] = workspace;
      if (csrf && method !== "GET") headers["x-csrf-token"] = csrf;
      const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
      const result = await response.json() as Body;
      assert.ok((Array.isArray(expected) ? expected : [expected]).includes(response.status), `${method} ${path}: ${response.status} ${JSON.stringify(result)}`);
      const sessionCookie = response.headers.getSetCookie()[0];
      if (sessionCookie) cookie = sessionCookie.split(";")[0]!;
      return { status: response.status, body: result };
    }

    const owner = await request("/auth/register-owner", { method: "POST", expected: 201, body: { email: "financial@example.test", name: "Financial test", password: "test-only-password", workspaceName: "Financial A" } });
    assert.match(cookie, /^scalyns\.erp\.sid=/);
    const wrongCookie = await fetch(`${base}/auth/me`, { headers: { cookie: cookie.replace("scalyns.erp.sid=", "scalyns.sid=") } });
    assert.equal(wrongCookie.status, 401, "a Workspace cookie must not authenticate the standalone ERP");
    workspaceId = owner.body.currentWorkspace!.id;
    const companyA = workspaceId;
    csrf = (await request("/auth/csrf")).body.csrfToken!;
    const customerId = (await request("/erp/customers", { method: "POST", body: { displayName: "Customer" } })).body.customer!.id;
    const line = { name: "Line", quantity: 1, unitPrice: 100 };
    async function createDocument(kind: "quote" | "order" | "invoice", lines = [line]) {
      return (await request(`/erp/${kind === "quote" ? "quotes" : kind === "order" ? "orders" : "invoices"}`, { method: "POST", body: { customerId, lines } })).body[kind]!;
    }
    async function expense(amount = 100) { return (await request("/erp/expenses", { method: "POST", body: { description: "Expense", amount } })).body.expense!; }
    async function invoice(amount = 100) {
      const draft = await createDocument("invoice", [{ ...line, unitPrice: amount }]);
      return (await request(`/erp/invoices/${draft.id}/issue`, { method: "POST" })).body.invoice!;
    }

    await context.test("quotes, orders and invoices persist the same rounded line/header totals", async () => {
      for (const kind of ["quote", "order", "invoice"] as const) {
        const lines = Array.from({ length: 3 }, (_, index) => ({ name: `Small ${index}`, quantity: 1, unitPrice: 0.05, discountPercent: 10 }));
        const document = await createDocument(kind, lines);
        assert.equal(document.subtotal, "0.15"); assert.equal(document.discountTotal, "0.03"); assert.equal(document.total, "0.12");
        assert.deepEqual(document.lines.map((entry) => entry.total), ["0.04", "0.04", "0.04"]);
      }
    });

    await context.test("order and quote edits replace lines and recalculate all header amounts", async () => {
      for (const kind of ["quote", "order"] as const) {
        const original = await createDocument(kind);
        const collection = kind === "quote" ? "quotes" : "orders";
        const updated = (await request(`/erp/${collection}/${original.id}`, { method: "PATCH", body: { notes: "Updated", lines: [{ name: "Fixed", quantity: 3, unitPrice: 10, discountAmount: 5 }] } })).body[kind]!;
        assert.equal(updated.subtotal, "30.00"); assert.equal(updated.discountTotal, "5.00"); assert.equal(updated.total, "25.00");
        assert.equal(updated.lines.length, 1); assert.equal(updated.lines[0]!.total, "25.00");
        assert.equal((await request(`/erp/${collection}/${original.id}`)).body[kind]!.total, "25.00");
        if (kind === "quote") {
          await request(`/erp/quotes/${original.id}`, { method: "PATCH", body: { currency: "USD" }, expected: 400 });
          assert.equal((await request(`/erp/quotes/${original.id}`)).body.quote!.currency, "BRL");
        }
      }
    });

    await context.test("metadata and total edits preserve partial expense payments and their details", async () => {
      const original = await expense();
      const paid = (await request(`/erp/expenses/${original.id}/pay`, { method: "POST", body: { amount: 40, paymentMethod: "bank_transfer", referenceNumber: "PAY-40" } })).body.expense!;
      const metadata = (await request(`/erp/expenses/${original.id}`, { method: "PATCH", body: { amount: 100, status: "open", notes: "Keep payment" } })).body.expense!;
      assert.equal(metadata.amountPaid, "40.00"); assert.equal(metadata.balanceDue, "60.00"); assert.equal(metadata.status, "partially_paid");
      assert.equal(metadata.paidAt, paid.paidAt); assert.equal(metadata.referenceNumber, "PAY-40"); assert.equal(metadata.paymentMethod, "bank_transfer");
      const increased = (await request(`/erp/expenses/${original.id}`, { method: "PATCH", body: { amount: 150 } })).body.expense!;
      assert.equal(increased.amountPaid, "40.00"); assert.equal(increased.balanceDue, "110.00");
      for (const body of [{ amount: 39.99 }, { currency: "USD" }, { status: "draft" }, { referenceNumber: "CHANGED" }]) await request(`/erp/expenses/${original.id}`, { method: "PATCH", expected: 400, body });
      const unchanged = (await request(`/erp/expenses/${original.id}`)).body.expense!;
      assert.deepEqual(unchanged, increased);
      const settled = (await request(`/erp/expenses/${original.id}`, { method: "PATCH", body: { amount: 40 } })).body.expense!;
      assert.equal(settled.amountPaid, "40.00"); assert.equal(settled.balanceDue, "0.00"); assert.equal(settled.status, "paid");
    });

    await context.test("parallel payments and edits cannot overwrite an expense's paid amount", async () => {
      const original = await expense();
      const payments = await Promise.all([1, 2].map(() => request(`/erp/expenses/${original.id}/pay`, { method: "POST", body: { amount: 70 }, expected: [200, 400] })));
      assert.deepEqual(payments.map((entry) => entry.status).sort(), [200, 400]);
      const paid = (await request(`/erp/expenses/${original.id}`)).body.expense!;
      assert.equal(paid.amountPaid, "70.00"); assert.equal(paid.balanceDue, "30.00");
      const editing = await expense();
      await Promise.all([
        request(`/erp/expenses/${editing.id}/pay`, { method: "POST", body: { amount: 40 } }),
        request(`/erp/expenses/${editing.id}`, { method: "PATCH", body: { amount: 120, notes: "Concurrent edit" } }),
      ]);
      const result = (await request(`/erp/expenses/${editing.id}`)).body.expense!;
      assert.equal(result.amount, "120.00"); assert.equal(result.amountPaid, "40.00"); assert.equal(result.balanceDue, "80.00");
    });

    await context.test("concurrent receipts serialize and their sum equals the invoice balance", async () => {
      const original = await invoice(0.1);
      const receipts = await Promise.all(Array.from({ length: 20 }, () => request(`/erp/invoices/${original.id}/payments`, { method: "POST", body: { amount: 0.01 }, expected: [200, 400] })));
      assert.equal(receipts.filter((entry) => entry.status === 200).length, 10);
      const result = (await request(`/erp/invoices/${original.id}`)).body.invoice!;
      assert.equal(result.amountPaid, "0.10"); assert.equal(result.balanceDue, "0.00"); assert.equal(result.payments.length, 10);
      await request(`/erp/invoices/${original.id}`, { method: "DELETE", expected: 400 });
      await request(`/erp/invoices/${original.id}/void`, { method: "POST", body: { reason: "Must reverse payments first" }, expected: 400 });
    });

    await context.test("receipt reversals preserve the payment record and restore the exact balance", async () => {
      const original = await invoice();
      const paid = (await request(`/erp/invoices/${original.id}/payments`, { method: "POST", body: { amount: 33.33 } })).body.invoice!;
      const paymentId = paid.payments[0]!.id;
      const reversed = (await request(`/erp/payments/${paymentId}/void`, { method: "POST" })).body.invoice!;
      assert.equal(reversed.amountPaid, "0.00"); assert.equal(reversed.balanceDue, "100.00"); assert.equal(reversed.payments[0]!.status, "void");
      await request(`/erp/payments/${paymentId}/void`, { method: "POST", expected: 400 });
      const canceled = (await request(`/erp/invoices/${original.id}/void`, { method: "POST", body: { reason: "Receipt entry reversed" } })).body.invoice!;
      assert.equal(canceled.balanceDue, "0.00"); assert.equal(canceled.total, "100.00");
    });

    await context.test("drafts cannot receive payments and paid expenses cannot disappear through cancellation/archive", async () => {
      const draft = await createDocument("invoice");
      await request(`/erp/invoices/${draft.id}/payments`, { method: "POST", body: { amount: 1 }, expected: 400 });
      const original = await expense();
      await request(`/erp/expenses/${original.id}/pay`, { method: "POST", body: { amount: 1 } });
      await request(`/erp/expenses/${original.id}/cancel`, { method: "POST", body: { reason: "Would hide cash" }, expected: 400 });
      await request(`/erp/expenses/${original.id}`, { method: "DELETE", expected: 400 });
      const unpaid = await expense();
      const canceled = (await request(`/erp/expenses/${unpaid.id}/cancel`, { method: "POST", body: { reason: "Unpaid obligation canceled" } })).body.expense!;
      assert.equal(canceled.balanceDue, "0.00"); assert.equal(canceled.amount, "100.00");
    });

    await context.test("quote conversion is atomic under concurrent attempts and snapshots stay consistent", async () => {
      const quote = await createDocument("quote");
      await request(`/erp/quotes/${quote.id}/send`, { method: "POST" });
      await request(`/erp/quotes/${quote.id}/accept`, { method: "POST" });
      const results = await Promise.all([1, 2].map(() => request(`/erp/quotes/${quote.id}/convert-to-order`, { method: "POST", expected: [200, 400] })));
      assert.deepEqual(results.map((entry) => entry.status).sort(), [200, 400]);
      assert.equal((await pool.query("select count(*)::int as count from erp_orders where quote_id = $1", [quote.id])).rows[0].count, 1);
      await request(`/erp/quotes/${quote.id}/accept`, { method: "POST", expected: 400 });
      const legacy = await createDocument("quote");
      await pool.query("update erp_quotes set status = 'accepted', total = total + 0.01 where id = $1", [legacy.id]);
      const rejected = await request(`/erp/quotes/${legacy.id}/convert-to-order`, { method: "POST", expected: 400 });
      assert.equal(rejected.body.message, "document_totals_inconsistent");
      assert.equal((await pool.query("select count(*)::int as count from erp_orders where quote_id = $1", [legacy.id])).rows[0].count, 0);
    });

    await context.test("document sequences cross 009999 safely and parallel creations get distinct numbers", async () => {
      for (const kind of ["quote", "order", "invoice"] as const) {
        const original = await createDocument(kind);
        const table = kind === "quote" ? "erp_quotes" : kind === "order" ? "erp_orders" : "erp_invoices";
        const prefix = kind === "quote" ? "ORC" : kind === "order" ? "PED" : "INV";
        await pool.query(`update ${table} set number = $1 where id = $2`, [`${prefix}-010000`, original.id]);
        const documents = await Promise.all(Array.from({ length: 6 }, () => createDocument(kind)));
        assert.equal(new Set(documents.map((entry) => entry.number)).size, 6);
        assert.deepEqual(documents.map((entry) => entry.number).sort(), Array.from({ length: 6 }, (_, index) => `${prefix}-${String(10001 + index).padStart(6, "0")}`));
      }
    });

    await context.test("line insertion failures roll back document headers, replacement lines and audits", async () => {
      await pool.query(`create function test_reject_financial_line() returns trigger language plpgsql as $$ begin if NEW.name = 'FORCE-ROLLBACK' then raise exception 'deliberate test failure'; end if; return NEW; end $$`);
      for (const table of ["erp_quote_items", "erp_order_items", "erp_invoice_items"]) await pool.query(`create trigger test_reject_line before insert on ${table} for each row execute function test_reject_financial_line()`);
      for (const kind of ["quote", "order", "invoice"] as const) {
        const collection = kind === "quote" ? "quotes" : kind === "order" ? "orders" : "invoices";
        const before = (await pool.query(`select count(*)::int as count from erp_${collection}`)).rows[0].count;
        const audits = (await pool.query("select count(*)::int as count from audit_logs where action = $1", [`erp.${kind}.create`])).rows[0].count;
        await request(`/erp/${collection}`, { method: "POST", body: { customerId, lines: [{ ...line, name: "FORCE-ROLLBACK" }] }, expected: 500 });
        assert.equal((await pool.query(`select count(*)::int as count from erp_${collection}`)).rows[0].count, before);
        assert.equal((await pool.query("select count(*)::int as count from audit_logs where action = $1", [`erp.${kind}.create`])).rows[0].count, audits);
      }
      const order = await createDocument("order");
      await request(`/erp/orders/${order.id}`, { method: "PATCH", body: { lines: [{ ...line, name: "FORCE-ROLLBACK" }] }, expected: 500 });
      assert.deepEqual((await request(`/erp/orders/${order.id}`)).body.order, order);
    });

    await context.test("audit failure rolls back a partially paid expense edit", async () => {
      const original = await expense();
      const paid = (await request(`/erp/expenses/${original.id}/pay`, { method: "POST", body: { amount: 40 } })).body.expense!;
      await pool.query(`create function test_reject_financial_audit() returns trigger language plpgsql as $$ begin if NEW.action = 'erp.expense.update' then raise exception 'deliberate audit failure'; end if; return NEW; end $$`);
      await pool.query("create trigger test_reject_audit before insert on audit_logs for each row execute function test_reject_financial_audit()");
      try {
        await request(`/erp/expenses/${original.id}`, { method: "PATCH", body: { amount: 150 }, expected: 500 });
        assert.deepEqual((await request(`/erp/expenses/${original.id}`)).body.expense, paid);
      } finally { await pool.query("drop trigger test_reject_audit on audit_logs; drop function test_reject_financial_audit()"); }
    });

    await context.test("pending and overdue indicators exclude drafts and canceled documents", async () => {
      const before = (await request("/erp/expenses")).body.counts!.open;
      const posted = (await request("/erp/expenses", { method: "POST", body: { description: "Overdue partial", amount: 10, dueDate: "2000-01-01" } })).body.expense!;
      await request(`/erp/expenses/${posted.id}/pay`, { method: "POST", body: { amount: 3 } });
      await request("/erp/expenses", { method: "POST", body: { description: "Overdue draft", status: "draft", amount: 20, dueDate: "2000-01-01" } });
      const canceled = (await request("/erp/expenses", { method: "POST", body: { description: "Canceled", amount: 30, dueDate: "2000-01-01" } })).body.expense!;
      await request(`/erp/expenses/${canceled.id}/cancel`, { method: "POST", body: { reason: "No obligation" } });
      for (const [amount, state] of [[40, "issued"], [50, "draft"], [60, "void"]] as const) {
        const entry = (await request("/erp/invoices", { method: "POST", body: { customerId, dueDate: "2000-01-01", lines: [{ ...line, unitPrice: amount }] } })).body.invoice!;
        if (state !== "draft") await request(`/erp/invoices/${entry.id}/issue`, { method: "POST" });
        if (state === "void") await request(`/erp/invoices/${entry.id}/void`, { method: "POST", body: { reason: "Canceled" } });
      }
      assert.equal((await request("/erp/expenses")).body.counts!.open, before + 1);
      const dashboard = (await request("/erp/dashboard")).body.dashboard!;
      assert.equal(dashboard.overduePayables, 7);
      assert.equal(dashboard.overdueReceivables, 40);
      const today = (await pool.query("select to_char(now() at time zone 'UTC', 'YYYY-MM-DD') as day")).rows[0].day as string;
      await request("/erp/expenses", { method: "POST", body: { description: "Due today", amount: 70, dueDate: today } });
      const dueToday = (await request("/erp/invoices", { method: "POST", body: { customerId, dueDate: today, lines: [{ ...line, unitPrice: 80 }] } })).body.invoice!;
      await request(`/erp/invoices/${dueToday.id}/issue`, { method: "POST" });
      const stillNotLate = (await request("/erp/dashboard")).body.dashboard!;
      assert.equal(stillNotLate.overduePayables, 7);
      assert.equal(stillNotLate.overdueReceivables, 40);
    });

    await context.test("cross-company customer/item/order references never create financial records", async () => {
      const companyB = (await request("/workspaces", { method: "POST", body: { name: "Financial B" } })).body.workspace!.id;
      const foreignCustomer = (await request("/erp/customers", { method: "POST", workspace: companyB, body: { displayName: "Other company" } })).body.customer!.id;
      const foreignItem = (await request("/erp/items", { method: "POST", workspace: companyB, body: { name: "Other item" } })).body.item!.id;
      const foreignOrder = (await request("/erp/orders", { method: "POST", workspace: companyB, body: { customerId: foreignCustomer, lines: [line] } })).body.order!.id;
      for (const collection of ["quotes", "orders", "invoices"]) {
        await request(`/erp/${collection}`, { method: "POST", workspace: companyA, body: { customerId: foreignCustomer, lines: [line] }, expected: 404 });
        await request(`/erp/${collection}`, { method: "POST", workspace: companyA, body: { customerId, lines: [{ ...line, itemId: foreignItem }] }, expected: 404 });
      }
      await request("/erp/invoices", { method: "POST", workspace: companyA, body: { customerId, orderId: foreignOrder, lines: [line] }, expected: 404 });
      await request("/erp/orders", { method: "POST", workspace: companyA, body: { customerId, lines: [{ ...line, itemId: randomUUID() }] }, expected: 404 });
    });

    await request("/auth/logout", { method: "POST" });
    assert.equal(cookie, "scalyns.erp.sid=");
    await request("/auth/me", { expected: 401 });
  } finally {
    server.closeAllConnections();
    if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    await pool.end();
  }
});
