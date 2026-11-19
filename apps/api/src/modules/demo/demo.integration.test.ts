import assert from "node:assert/strict";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

const databaseUrl = process.env.DEMO_TEST_DATABASE_URL;
test("CRM/ERP self-service demo lifecycle and server-side restrictions", { skip: databaseUrl ? false : "Run pnpm test:demo for disposable PostgreSQL coverage", timeout: 180_000 }, async (context) => {
  const address = new URL(databaseUrl!);
  assert.ok(["localhost", "127.0.0.1"].includes(address.hostname));
  assert.equal(address.pathname, "/scalyns_erp_financial_test");
  process.env.DATABASE_URL = databaseUrl;
  const { db, pool, seedCore } = await import("@scalyns/db");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { createApiServer } = await import("../../server.js");
  const { loadApiEnv } = await import("../../shared/env.js");
  const { cleanupDemoSessions } = await import("./demo.service.js");
  const servers: ReturnType<typeof createApiServer>[] = [];
  const diagnostics: unknown[][] = [];
  const logger = { info() {}, error(...args: unknown[]) { diagnostics.push(args); if (args[0] !== "Demo Turnstile verification failed") console.error(...args); } };
  async function start(app: "crm" | "erp", demo: boolean) {
    const env = loadApiEnv({ DATABASE_URL: databaseUrl, NODE_ENV: "test", COOKIE_SECURE: "false", CSRF_SECRET: "demo-test-csrf-secret", SESSION_COOKIE_NAME: `scalyns.${app}-demo.sid`, DEMO_MODE: String(demo), DEMO_APP: app, PRIVATE_FILE_DIR: tmpdir(), AUTH_RATE_LIMIT_MAX: "1000", INTERNAL_JOB_TOKEN: "demo-test-internal-token" });
    const server = createApiServer({ env, logger }); servers.push(server);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const bound = server.address(); assert.ok(bound && typeof bound !== "string");
    const base = `http://127.0.0.1:${bound.port}`; env.publicAppUrl = base; env.demoFallbackUrl = `${base}/marketing`;
    return { base, env };
  }
  type Client = { base: string; cookie: string; workspaceId: string; userId: string; csrf: string; token: string };
  async function request(client: Pick<Client, "base"> & Partial<Client>, path: string, method = "GET", body?: unknown) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (client.cookie) headers.cookie = client.cookie;
    if (client.workspaceId) headers["x-workspace-id"] = client.workspaceId;
    if (client.csrf) headers["x-csrf-token"] = client.csrf;
    return fetch(`${client.base}${path}`, { method, headers, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(30_000) });
  }
  async function issue(base: string, locale = "en") {
    const response = await request({ base }, "/demo/access", "POST", { email: "visitor@example.test", name: "Demo Visitor", turnstileToken: "test-token", locale });
    assert.equal(response.status, 200, await response.clone().text());
    const { url } = await response.json() as { url: string };
    return new URL(url).searchParams.get("token")!;
  }
  async function enter(base: string, locale: "en" | "pt-BR") {
    const token = await issue(base, locale);
    const response = await request({ base }, `/demo/start?token=${encodeURIComponent(token)}`);
    assert.equal(response.status, 302);
    assert.ok(response.headers.get("location")?.includes(`locale=${locale}`));
    const cookie = response.headers.getSetCookie().find((value) => value.startsWith("scalyns."))!.split(";")[0]!;
    const client: Client = { base, cookie, workspaceId: "", userId: "", csrf: "", token };
    const me = await request(client, "/auth/me"); assert.equal(me.status, 200);
    const info = await me.json() as { currentWorkspaceId: string; user: { id: string } };
    client.workspaceId = info.currentWorkspaceId; client.userId = info.user.id;
    client.csrf = ((await (await request(client, "/auth/csrf")).json()) as { csrfToken: string }).csrfToken;
    return client;
  }
  try {
    for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt >= 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") }); await seedCore();
    const ordinary = await start("erp", false);
    const registered = await request(ordinary, "/auth/register-owner", "POST", { email: "owner@example.test", name: "Owner", password: "test-password-only", workspaceName: "Permanent company" });
    assert.equal(registered.status, 201);
    const ownerWorkspace = ((await registered.json()) as { currentWorkspace: { id: string } }).currentWorkspace.id;
    const owner = { base: ordinary.base, cookie: registered.headers.getSetCookie()[0]!.split(";")[0]!, workspaceId: ownerWorkspace };
    const erp = await start("erp", true); const crm = await start("crm", true);
    const br = await enter(erp.base, "pt-BR"); const en = await enter(erp.base, "en"); const sales = await enter(crm.base, "en");

    await context.test("real sessions open independent, localized and reconciled ERP data", async () => {
      assert.notEqual(br.workspaceId, en.workspaceId);
      for (const [client, currency, locale] of [[br, "BRL", "pt-BR"], [en, "USD", "en"]] as const) {
        const apps = await (await request(client, `/workspaces/${client.workspaceId}/apps`)).json() as { context: { isAdmin: boolean; roleKey: string; permissions: string[]; demo: { currency: string; locale: string } }; apps: { appKey: string }[] };
        assert.equal(apps.context.isAdmin, false); assert.equal(apps.context.roleKey, "demo");
        assert.equal(apps.context.demo.locale, locale); assert.equal(apps.context.demo.currency, currency);
        assert.deepEqual(apps.apps.map((app) => app.appKey), ["erp"]);
        assert.equal((await request(client, "/erp/dashboard/analytics")).status, 200);
        assert.equal((await request(client, "/erp/items?limit=100")).status, 200);
        assert.equal((await pool.query("select default_currency from erp_settings where workspace_id=$1", [client.workspaceId])).rows[0].default_currency, currency);
        const wrongTotals = await pool.query("select i.id from erp_invoices i join erp_invoice_items l on l.invoice_id=i.id where i.workspace_id=$1 group by i.id having sum(l.total) <> i.total", [client.workspaceId]);
        assert.equal(wrongTotals.rowCount, 0);
        const wrongPayments = await pool.query("select i.id from erp_invoices i left join erp_payments p on p.invoice_id=i.id and p.status='recorded' where i.workspace_id=$1 group by i.id having coalesce(sum(p.amount),0) <> i.amount_paid", [client.workspaceId]);
        assert.equal(wrongPayments.rowCount, 0);
        const created = await request(client, "/erp/customers", "POST", { displayName: "Visitor-created customer" }); assert.equal(created.status, 200);
      }
      assert.equal((await request({ ...br, workspaceId: en.workspaceId }, "/erp/customers")).status, 403);
      const foreignItem = (await pool.query("select id from erp_items where workspace_id=$1 and track_inventory=true limit 1", [en.workspaceId])).rows[0].id;
      assert.equal((await request(br, "/erp/inventory/movements", "POST", { itemId: foreignItem, type: "in", quantity: 5 })).status, 404);
      const stock = (await pool.query("select item_id,quantity from erp_inventory_balance where workspace_id=$1 limit 1", [br.workspaceId])).rows[0];
      const movements = await Promise.all([5, 7].map((quantity) => request(br, "/erp/inventory/movements", "POST", { itemId: stock.item_id, type: "in", quantity })));
      assert.deepEqual(movements.map((response) => response.status), [200, 200]);
      assert.equal((await pool.query("select quantity from erp_inventory_balance where workspace_id=$1 and item_id=$2", [br.workspaceId, stock.item_id])).rows[0].quantity, stock.quantity + 12);
      assert.equal((await request({ ...br, cookie: br.cookie.replace("scalyns.erp-demo.sid=", "scalyns.sid=") }, "/auth/me")).status, 401);
    });

    await context.test("both demos reject administrative requests even when made directly", async () => {
      for (const client of [br, sales]) {
        for (const [method, path] of [["POST", "/workspaces"], ["POST", `/workspaces/${client.workspaceId}/invitations`], ["PATCH", `/workspaces/${client.workspaceId}`], ["GET", "/memberships"], ["GET", "/roles"], ["GET", "/teams"], ["GET", "/users"], ["POST", "/auth/register-owner"], ["POST", "/auth/login"], ["POST", "/invitations/fake/accept"], ["GET", "/connectors/configs"], ["GET", "/erp/settings"], ["POST", "/email/messages/send"], ["POST", "/calendar/oauth/start"]]) {
          const response = await request(client, path!, method!, {}); assert.equal(response.status, 403, `${method} ${path}: ${await response.clone().text()}`);
          assert.equal(((await response.json()) as { error: string }).error, "demo_restricted");
        }
      }
      const access = await (await request(sales, "/crm/context")).json() as { isAdmin: boolean; demo: unknown };
      assert.equal(access.isAdmin, false); assert.ok(access.demo);
      assert.equal((await request(sales, "/contacts?type=person&limit=100")).status, 200);
    });

    await context.test("old owner demos are restricted, while ordinary production owners retain administration", async () => {
      const { requireExternalDelivery } = await import("./demo.delivery.js");
      await assert.rejects(requireExternalDelivery(db, sales.workspaceId), { message: "demo_external_delivery_disabled" });
      await requireExternalDelivery(db, ownerWorkspace);
      await pool.query("update workspace_memberships set role_id=(select id from roles where workspace_id=$1 and key='owner') where workspace_id=$1", [sales.workspaceId]);
      const legacy = { ...sales, base: ordinary.base, cookie: sales.cookie.replace("scalyns.crm-demo.sid=", "scalyns.erp-demo.sid=") };
      const legacyAccess = await (await request(legacy, "/crm/context")).json() as { isAdmin: boolean; permissions: string[] };
      assert.equal(legacyAccess.isAdmin, false); assert.equal(legacyAccess.permissions.includes("users.invite.workspace"), false);
      assert.equal((await request(legacy, "/workspaces", "POST", { name: "Escape" })).status, 403);
      const ordinaryAccess = await (await request(owner, `/workspaces/${ownerWorkspace}/apps`)).json() as { context: { isAdmin: boolean; permissions: string[] } };
      assert.equal(ordinaryAccess.context.isAdmin, true); assert.ok(ordinaryAccess.context.permissions.includes("users.invite.workspace"));
      assert.equal((await request(ordinary, "/demo/access", "POST", { turnstileToken: "test" })).status, 404);
    });

    await context.test("restricted CRM users can still use operational records, notes and checklists", async () => {
      for (const path of ["/crm/directory", "/pipelines", "/leads", "/activities", "/activity-tags", "/work-requests", "/work-request-boards", "/fields?entity=lead", "/email/templates", "/sms/templates"]) {
        const response = await request(sales, path); assert.equal(response.status, 200, `${path}: ${await response.clone().text()}`);
      }
      const leadId = (await pool.query("select id from leads where workspace_id=$1 limit 1", [sales.workspaceId])).rows[0].id;
      const noteResponse = await request(sales, `/leads/${leadId}/notes`, "POST", { body: "Visitor note" });
      assert.equal(noteResponse.status, 200, await noteResponse.clone().text());
      const noteId = ((await noteResponse.json()) as { note: { id: string } }).note.id;
      assert.equal((await request(sales, `/lead-notes/${noteId}`, "PATCH", { body: "Updated visitor note" })).status, 200);
      const item = (await pool.query("select id from work_request_checklist_items where workspace_id=$1 limit 1", [sales.workspaceId])).rows[0].id;
      assert.equal((await request(sales, `/work-request-checklist/${item}`, "PATCH", { isCompleted: true })).status, 200);
      assert.equal((await request(sales, "/fields", "POST", { entity: "lead", key: "admin_escape", name: "Escape" })).status, 403);
    });

    await context.test("one-time, expired and concurrent links cannot bypass session capacity", async () => {
      erp.env.demoFallbackUrl = `${erp.base}/marketing?lang=pt#contato`;
      const missing = new URL((await request(erp, "/demo/start")).headers.get("location")!);
      assert.equal(missing.hash, "#contato"); assert.equal(missing.searchParams.get("lang"), "pt"); assert.equal(missing.searchParams.get("demo"), "error");
      const reuse = await request(br, `/demo/start?token=${br.token}`); assert.ok(reuse.headers.get("location")?.includes("demo=error"));
      const expiredToken = await issue(erp.base);
      await pool.query("update demo_sessions set token_expires_at=now()-interval '1 second' where consumed_at is null");
      assert.ok((await request(erp, `/demo/start?token=${expiredToken}`)).headers.get("location")?.includes("demo=error"));
      const tokens = await Promise.all([issue(erp.base), issue(erp.base)]);
      erp.env.demoMaxActive = 3;
      const results = await Promise.all(tokens.map((token) => request(erp, `/demo/start?token=${token}`)));
      assert.equal(results.filter((result) => result.headers.get("location")?.includes("demo=1")).length, 1);
      assert.equal((await request(erp, "/demo/access", "POST", { turnstileToken: "test" })).status, 503);
    });

    await context.test("expiry is server-enforced and cleanup removes both populated graphs and temporary identities", async () => {
      await pool.query("update demo_sessions set session_expires_at=now()-interval '1 second' where workspace_id=any($1::uuid[])", [[br.workspaceId, sales.workspaceId]]);
      assert.equal((await request(br, "/auth/me")).status, 401);
      const cleanup = await cleanupDemoSessions(db, { privateFileDir: tmpdir() }); assert.equal(cleanup.removedWorkspaces, 2);
      assert.equal((await pool.query("select id from users where id=any($1::uuid[])", [[br.userId, sales.userId]])).rowCount, 0);
      assert.equal((await pool.query("select id from erp_invoices where workspace_id=$1", [br.workspaceId])).rowCount, 0);
      assert.equal((await pool.query("select id from workspaces where id=$1", [ownerWorkspace])).rowCount, 1);
      assert.equal((await request(en, "/erp/customers")).status, 200);
      assert.equal((await cleanupDemoSessions(db, { privateFileDir: tmpdir() })).removedWorkspaces, 0);
    });
    await context.test("captcha refusals, configuration and provider failures have separate responses and redacted diagnostics", async () => {
      const originalFetch = globalThis.fetch;
      const before = (await pool.query("select count(*)::int as count from demo_sessions")).rows[0].count;
      const secret = "test-only-private-cloudflare-secret";
      const token = "test-only-browser-captcha-token";
      erp.env.turnstileSecret = secret;
      let providerCode = "timeout-or-duplicate";
      globalThis.fetch = async (input, init) => {
        if (String(input) === "https://challenges.cloudflare.com/turnstile/v0/siteverify") return Response.json({ success: false, "error-codes": [providerCode], secret, response: token });
        return originalFetch(input, init);
      };
      try {
        for (const [code, status, publicCode] of [["timeout-or-duplicate", 400, "bad_request"], ["invalid-input-secret", 503, "demo_not_configured"], ["internal-error", 503, "captcha_unavailable"]] as const) {
          providerCode = code;
          const response = await request(erp, "/demo/access", "POST", { turnstileToken: token, locale: "en" });
          assert.equal(response.status, status);
          const body = await response.json() as { error: string; message: string };
          assert.equal(body.error, publicCode);
          if (status === 400) assert.equal(body.message, "captcha_failed");
          const diagnostic = diagnostics.at(-1)![1] as { requestId: string; errorCodes: string[]; appKey: string };
          assert.deepEqual(diagnostic.errorCodes, [code]); assert.equal(diagnostic.appKey, "erp");
          assert.equal(diagnostic.requestId, response.headers.get("x-request-id"));
        }
        const logged = JSON.stringify(diagnostics);
        assert.ok(!logged.includes(secret)); assert.ok(!logged.includes(token));
        assert.equal((await pool.query("select count(*)::int as count from demo_sessions")).rows[0].count, before, "failed captcha must not issue an entry token");
      } finally { globalThis.fetch = originalFetch; erp.env.turnstileSecret = undefined; }
    });
    if (process.env.SCALYNS_DEMO_BROWSER === "true") await context.test("browser: marketing forms, localized ERP and restricted CRM", { timeout: 180_000 }, async () => {
      erp.env.demoMaxActive = 20;
      const { checkDemoBrowsers } = await import(new URL("../../../../../scripts/demo-browser-checks.mjs", import.meta.url).href);
      await checkDemoBrowsers({ erp, crm, expire: async (workspaceId: string) => { await pool.query("update demo_sessions set session_expires_at=now()-interval '1 second' where workspace_id=$1", [workspaceId]); } });
    });
  } finally {
    await Promise.all(servers.map((server) => new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()))));
    await pool.end();
  }
});
