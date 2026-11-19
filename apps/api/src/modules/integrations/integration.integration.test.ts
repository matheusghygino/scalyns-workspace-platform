import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import type { IntegrationConnection, IntegrationHubResponse } from "@scalyns/api-contracts";

const databaseUrl = process.env.INTEGRATIONS_TEST_DATABASE_URL;
test("Integration Hub: migration, real HTTP authorization, lifecycle and existing consumers", { skip: databaseUrl ? false : "Run pnpm test:integrations for disposable PostgreSQL coverage", timeout: 180_000 }, async (suite) => {
  const address = new URL(databaseUrl!);
  assert.ok(["localhost", "127.0.0.1"].includes(address.hostname));
  assert.equal(address.pathname, "/scalyns_integrations_test");
  process.env.DATABASE_URL = databaseUrl;
  const key = "synthetic-hub-encryption-key";
  process.env.SECRETS_ENCRYPTION_KEY = key;
  const { db, pool, seedCore, connectorConfigs, calendarConnections, oauthTokens, workspaceApps, workspaceMemberships, membershipAppGrants, users, workspaces, roles, permissions, rolePermissions } = await import("@scalyns/db");
  const { eq, sql } = await import("drizzle-orm");
  const { readMigrationFiles } = await import("drizzle-orm/migrator");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js");
  const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { createApiServer } = await import("../../server.js");
  const { loadApiEnv } = await import("../../shared/env.js");
  const { backfillIntegrationSecrets } = await import("./integration.backfill.js");
  const { readQuoApiKey } = await import("../connectors/connector.service.js");
  const { decryptSecret, encryptSecret } = await import("../../shared/crypto/secrets.js");
  const { assertIntegrationUse } = await import("./integration.policy.js");
  const { resolveCalendarEnv, isCalendarConfigured } = await import("../calendar/calendar.config.js");
  const originalFetch = globalThis.fetch;
  let providerRequests = 0;
  let rejectQuo = false;
  let quoPhoneId = "PN-synthetic";
  let waitForQuo: (() => Promise<void>) | undefined;
  let expireGlsToken = false;
  const logs: string[] = [];
  const apiEnv = loadApiEnv({ DATABASE_URL: databaseUrl, NODE_ENV: "test", CSRF_SECRET: "synthetic-hub-csrf-secret", SECRETS_ENCRYPTION_KEY: key, COOKIE_SECURE: "false", AUTH_RATE_LIMIT_MAX: "1000", GOOGLE_CLIENT_ID: "synthetic-google-client", GOOGLE_CLIENT_SECRET: "synthetic-google-client-secret", GOOGLE_REDIRECT_URI: "http://localhost:4000/connectors/google/callback", WORKSPACE_PUBLIC_URL: "http://localhost:3000" });
  const server = createApiServer({ env: apiEnv, logger: { info: (message) => logs.push(message), error: (message) => logs.push(message) } });
  let base = "";
  type Client = { cookie: string; workspaceId: string; csrf: string; membershipId: string; userId: string };
  async function request(client: Partial<Client>, path: string, method = "GET", body?: unknown) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (client.cookie) headers.cookie = client.cookie;
    if (client.workspaceId) headers["x-workspace-id"] = client.workspaceId;
    if (client.csrf) headers["x-csrf-token"] = client.csrf;
    return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(20_000) });
  }
  async function login(email: string, workspaceId: string, membershipId: string, userId: string): Promise<Client> {
    const response = await request({}, "/auth/login", "POST", { email, password: "synthetic-test-password" });
    assert.equal(response.status, 200, await response.clone().text());
    const client = { cookie: response.headers.getSetCookie()[0]!.split(";")[0]!, workspaceId, membershipId, userId, csrf: "" };
    client.csrf = ((await (await request(client, "/auth/csrf")).json()) as { csrfToken: string }).csrfToken;
    return client;
  }
  async function hub(client: Client) { const response = await request(client, "/integrations"); assert.equal(response.status, 200); return response.json() as Promise<IntegrationHubResponse>; }
  async function connection(client: Client, id: string) { return (await hub(client)).connections.find((entry) => entry.id === id)!; }
  async function create(client: Client, providerKey = "quo", capabilities = ["communications.read", "communications.sync", "sms.send"]) {
    const response = await request(client, "/integrations/connections", "POST", { providerKey, label: `Synthetic ${providerKey}`, credentials: providerKey === "quo" ? { apiKey: "synthetic-quo-api-key" } : { customerId: "1234567890" }, capabilities });
    assert.equal(response.status, 200, await response.clone().text());
    const body = await response.text(); assert.ok(!body.includes("synthetic-quo-api-key")); assert.ok(!body.includes("enc:v1:"));
    return (JSON.parse(body) as { connection: IntegrationConnection }).connection;
  }
  const legacyWorkspace = randomUUID(); const legacyConnection = randomUUID(); const legacyConversation = randomUUID();
  try {
    for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt >= 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
    const migrations = readMigrationFiles({ migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") });
    const hubMigrationIndex = migrations.findIndex((migration) => migration.sql.some((statement) => statement.includes("CREATE TABLE integration_app_grants")));
    assert.ok(hubMigrationIndex >= 0);
    const latest = migrations[hubMigrationIndex]!;
    assert.ok(latest.sql.some((statement) => statement.includes("CREATE TABLE integration_app_grants")));
    // Apply the actual ordered pre-Hub migrations, insert legacy data, then upgrade.
    for (const migration of migrations.slice(0, hubMigrationIndex)) await db.transaction(async (tx) => { for (const statement of migration.sql) if (statement.trim()) await tx.execute(sql.raw(statement)); });
    await pool.query("insert into workspaces(id,name,slug) values($1,'Legacy synthetic workspace','legacy-hub-test')", [legacyWorkspace]);
    await pool.query("insert into workspace_apps(workspace_id,app_key) values($1,'crm'),($1,'erp')", [legacyWorkspace]);
    await pool.query("insert into connector_configs(id,workspace_id,connector_key,label,enabled,status,config) values($1,$2,'quo','Legacy Quo',true,'connected',$3::jsonb)", [legacyConnection, legacyWorkspace, JSON.stringify({ quo: { apiKey: "synthetic-legacy-key", webhookKey: "synthetic-legacy-hook" } })]);
    await pool.query("insert into communication_conversations(id,workspace_id,connector_config_id,provider,external_id) values($1,$2,$3,'quo','legacy-thread')", [legacyConversation, legacyWorkspace, legacyConnection]);
    await pool.query("insert into oauth_tokens(workspace_id,connector_config_id,provider,access_token,refresh_token) values($1,$2,'google','synthetic-legacy-access','synthetic-legacy-refresh')", [legacyWorkspace, legacyConnection]);
    await db.transaction(async (tx) => { for (const statement of latest.sql) if (statement.trim()) await tx.execute(sql.raw(statement)); });
    for (const migration of migrations.slice(hubMigrationIndex + 1)) await db.transaction(async (tx) => { for (const statement of migration.sql) if (statement.trim()) await tx.execute(sql.raw(statement)); });
    await seedCore();

    await suite.test("upgrade preserves imported records and grants only the legacy CRM capabilities", async () => {
      const grants = await pool.query("select app_key,enabled,capabilities from integration_app_grants where connector_config_id=$1", [legacyConnection]);
      assert.equal(grants.rowCount, 1); assert.equal(grants.rows[0].app_key, "crm"); assert.equal(grants.rows[0].enabled, true);
      assert.deepEqual(grants.rows[0].capabilities, ["communications.read", "communications.sync", "sms.send"]);
      assert.equal((await pool.query("select id from communication_conversations where id=$1", [legacyConversation])).rowCount, 1);
      const dry = await backfillIntegrationSecrets(db);
      assert.equal(dry.configurationsNeedingEncryption, 1); assert.equal(dry.tokensNeedingEncryption, 1);
      assert.equal((await pool.query("select access_token from oauth_tokens where connector_config_id=$1", [legacyConnection])).rows[0].access_token, "synthetic-legacy-access");
      await backfillIntegrationSecrets(db, { apply: true, key });
      const again = await backfillIntegrationSecrets(db, { apply: true, key });
      assert.equal(again.configurationsNeedingEncryption, 0); assert.equal(again.tokensNeedingEncryption, 0);
      const [stored] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, legacyConnection));
      assert.equal(readQuoApiKey(stored!.config, key), "synthetic-legacy-key");
    });

    const workspace = (await db.insert(workspaces).values({ name: "Hub test", slug: `hub-${randomUUID()}` }).returning())[0]!;
    const roleMap = await copyDefaultRolesToWorkspace(db, workspace.id);
    await db.insert(workspaceApps).values([{ workspaceId: workspace.id, appKey: "crm" }, { workspaceId: workspace.id, appKey: "erp" }]);
    const passwordHash = await hashPassword("synthetic-test-password");
    async function member(email: string, roleId: string) {
      const [user] = await db.insert(users).values({ email, name: "Synthetic member", passwordHash }).returning();
      const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace.id, userId: user!.id, roleId, visibilityScope: "workspace" }).returning();
      await db.insert(membershipAppGrants).values(["crm", "erp"].map((appKey) => ({ workspaceId: workspace.id, membershipId: membership!.id, appKey })));
      return { user: user!, membership: membership! };
    }
    const ownerRecord = await member("owner@integration.example.test", roleMap.get("owner")!);
    const memberRecord = await member("member@integration.example.test", roleMap.get("member")!);
    const [customRole] = await db.insert(roles).values({ workspaceId: workspace.id, key: "custom-wide", name: "Custom with integration grants", isSystem: false }).returning();
    const permissionRows = await db.select().from(permissions);
    await db.insert(rolePermissions).values(permissionRows.filter((entry) => entry.key.startsWith("integrations.")).map((entry) => ({ roleId: customRole!.id, permissionId: entry.id })));
    const customRecord = await member("custom@integration.example.test", customRole!.id);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const bound = server.address(); assert.ok(bound && typeof bound !== "string"); base = `http://127.0.0.1:${bound.port}`;
    suite.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(base)) return originalFetch(input, init);
      providerRequests++;
      if (url === "https://api.quo.com/v1/phone-numbers") {
        if (waitForQuo) await waitForQuo();
        return Response.json(rejectQuo ? { message: "synthetic-provider-error-with-secret" } : { data: [{ id: quoPhoneId, number: "+15005550006", name: "Synthetic channel" }] }, { status: rejectQuo ? 401 : 200 });
      }
      if (url === "https://oauth2.googleapis.com/token") {
        const values = new URLSearchParams(String(init?.body));
        assert.equal(values.get("client_id"), "synthetic-google-client");
        assert.equal(values.get("client_secret"), "synthetic-google-client-secret");
        return Response.json({ access_token: "synthetic-oauth-access", refresh_token: "synthetic-oauth-refresh", scope: "https://www.googleapis.com/auth/adwords", expires_in: 3600 });
      }
      if (url.startsWith("https://localservices.googleapis.com/v1/detailedLeadReports:search?")) {
        assert.equal(init?.method, "GET"); assert.equal(init?.body, undefined);
        const target = new URL(url);
        assert.equal(target.searchParams.get("query"), "manager_customer_id:1234567890");
        assert.ok(target.searchParams.get("startDate.year")); assert.ok(target.searchParams.get("endDate.day"));
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic-oauth-access");
        if (expireGlsToken) { expireGlsToken = false; return Response.json({}, { status: 401 }); }
        return Response.json(target.searchParams.get("pageToken") ? {
          detailedLeadReports: [{ googleAdsLeadId: "gls-2", accountId: "9876543210", leadCreationTimestamp: "2026-10-02T10:00:00Z", messageLead: { customerName: "Synthetic message customer", consumerPhoneNumber: "+15005559999", jobType: "Inspection" } }],
        } : {
          nextPageToken: "gls-page-2",
          detailedLeadReports: [
            { googleAdsLeadId: "gls-1", accountId: "9876543210", leadCreationTimestamp: "2026-10-01T10:00:00Z", phoneLead: { consumerPhoneNumber: "+15005558888" }, chargeStatus: "CHARGED" },
            { googleAdsLeadId: "foreign-customer", accountId: "1111111111", leadCreationTimestamp: "2026-10-01T10:00:00Z", bookingLead: { customerName: "Unselected account" } },
          ],
        });
      }
      throw new Error("Unapproved external request in synthetic integration test");
    });
    const owner = await login(ownerRecord.user.email, workspace.id, ownerRecord.membership.id, ownerRecord.user.id);
    const ordinary = await login(memberRecord.user.email, workspace.id, memberRecord.membership.id, memberRecord.user.id);
    const custom = await login(customRecord.user.email, workspace.id, customRecord.membership.id, customRecord.user.id);
    let quo: IntegrationConnection;
    await suite.test("admin identity, CSRF, workspace context and catalog availability are enforced", async () => {
      assert.equal((await request({}, "/integrations")).status, 401);
      assert.equal((await request(ordinary, "/integrations")).status, 403);
      assert.equal((await request(custom, "/integrations")).status, 403);
      assert.equal((await request({ ...owner, workspaceId: legacyWorkspace }, "/integrations")).status, 403);
      assert.equal((await request({ ...owner, csrf: "" }, "/integrations/connections", "POST", { providerKey: "quo", label: "forged" })).status, 403);
      assert.equal((await request(owner, "/integrations/connections", "POST", { providerKey: "meta_ads", label: "Unavailable", capabilities: [] })).status, 400);
      quo = await create(owner);
      assert.equal(quo.credentialStatus, "unverified"); assert.equal(quo.sync.lastRecordedAt, null);
      const foreign = await request(owner, `/integrations/connections/${legacyConnection}/pause`, "POST", { expectedVersion: 1 }); assert.equal(foreign.status, 404);
      await assert.rejects(() => pool.query("insert into integration_app_grants(workspace_id,connector_config_id,app_key) values($1,$2,'foreign-app')", [legacyWorkspace, quo.id]), (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "23503"));
      assert.equal((await request(owner, `/integrations/connections/${quo.id}/grants/erp`, "PATCH", { expectedVersion: quo.version, enabled: true, capabilities: [] })).status, 400);
      assert.equal((await request(owner, `/integrations/connections/${quo.id}/grants/crm`, "PATCH", { expectedVersion: quo.version, enabled: true, capabilities: ["finance.write"] })).status, 400);
      const raw = (await pool.query("select config from connector_configs where id=$1", [quo.id])).rows[0].config;
      assert.ok(raw.quo.apiKey.startsWith("enc:v1:"));
      const legacyRead = await request(ordinary, "/connectors/configs"); assert.equal(legacyRead.status, 403);
    });
    await suite.test("provider test, read grants and personal Calendar isolation", async () => {
      const tested = await request(owner, `/integrations/connections/${quo.id}/test`, "POST"); assert.equal(tested.status, 200, await tested.clone().text());
      quo = await connection(owner, quo.id); assert.equal(quo.credentialStatus, "verified"); assert.equal(quo.sync.lastRecordedAt, null);
      await db.insert(calendarConnections).values([{ workspaceId: workspace.id, membershipId: owner.membershipId, accountLabel: "Owner calendar", refreshTokenEncrypted: "synthetic-personal-secret" }, { workspaceId: workspace.id, membershipId: ordinary.membershipId, accountLabel: "Other member private calendar", refreshTokenEncrypted: "synthetic-other-secret" }]);
      const details = await hub(owner); assert.equal(details.personalConnections.length, 1); assert.equal(details.personalConnections[0]!.accountLabel, "Owner calendar"); assert.ok(!JSON.stringify(details).includes("synthetic-personal-secret")); assert.ok(!JSON.stringify(details).includes("Other member private"));
      const [channel] = (await pool.query("insert into communication_channels(workspace_id,connector_config_id,provider,type,label,external_id) values($1,$2,'quo','phone','Synthetic','PN-synthetic') returning id", [workspace.id, quo.id])).rows;
      const [thread] = (await pool.query("insert into communication_conversations(workspace_id,connector_config_id,channel_id,provider,external_id) values($1,$2,$3,'quo','thread-synthetic') returning id", [workspace.id, quo.id, channel.id])).rows;
      assert.equal((await request(ordinary, `/communications/conversations/${thread.id}`)).status, 200);
      const grant = await request(owner, `/integrations/connections/${quo.id}/grants/crm`, "PATCH", { expectedVersion: quo.version, enabled: true, capabilities: ["communications.sync"] }); assert.equal(grant.status, 200);
      assert.equal((await request(ordinary, `/communications/conversations/${thread.id}`)).status, 404);
      assert.deepEqual(((await (await request(ordinary, "/communications/channels")).json()) as { channels: unknown[] }).channels, []);
      const before = providerRequests;
      const send = await request(ordinary, "/communications/messages/send-sms", "POST", { channelId: channel.id, to: ["+15005550006"], content: "Synthetic do not deliver" }); assert.equal(send.status, 403); assert.equal(providerRequests, before);
    });
    await suite.test("blocked SMS jobs remain pending without consuming delivery attempts or sending", async () => {
      const [channel] = (await pool.query("select id from communication_channels where connector_config_id=$1", [quo.id])).rows;
      const [campaign] = (await pool.query("insert into sms_campaigns(workspace_id,channel_id,name,body,status,created_by_membership_id) values($1,$2,'Synthetic campaign','Do not deliver','sending',$3) returning id", [workspace.id, channel.id, owner.membershipId])).rows;
      const [recipient] = (await pool.query("insert into sms_campaign_recipients(workspace_id,campaign_id,phone) values($1,$2,'+15005550006') returning id", [workspace.id, campaign.id])).rows;
      const [job] = (await pool.query("insert into sms_delivery_jobs(workspace_id,type,payload) values($1,'send_campaign_recipient',$2::jsonb) returning id", [workspace.id, JSON.stringify({ campaignRecipientId: recipient.id })])).rows;
      const { processSmsJobs } = await import("../sms-marketing/sms-marketing.service.js");
      const before = providerRequests;
      for (let attempt = 0; attempt < 4; attempt++) {
        await pool.query("update sms_delivery_jobs set run_after=now()-interval '1 minute' where id=$1", [job.id]);
        const result = await processSmsJobs(db, { workspaceId: workspace.id, limit: 10, secretsEncryptionKey: key });
        assert.equal(result.deferred, 1); assert.equal(result.failed, 0);
      }
      const pending = (await pool.query("select status,attempts from sms_delivery_jobs where id=$1", [job.id])).rows[0]; assert.equal(pending.status, "pending"); assert.equal(pending.attempts, 0);
      assert.equal((await pool.query("select status from sms_campaign_recipients where id=$1", [recipient.id])).rows[0].status, "pending");
      assert.equal((await pool.query("select status from sms_campaigns where id=$1", [campaign.id])).rows[0].status, "sending");
      assert.equal(providerRequests, before);
    });
    await suite.test("pausing blocks the legacy sync path; stale writes and duplicate creation are rejected", async () => {
      quo = await connection(owner, quo.id);
      const paused = await request(owner, `/integrations/connections/${quo.id}/pause`, "POST", { expectedVersion: quo.version }); assert.equal(paused.status, 200);
      assert.equal((await request(owner, `/integrations/connections/${quo.id}`, "PATCH", { expectedVersion: quo.version, label: "Stale overwrite" })).status, 409);
      const before = providerRequests;
      assert.equal((await request(owner, "/communications/sync/quo", "POST", { connectorConfigId: quo.id, limit: 5 })).status, 403); assert.equal(providerRequests, before);
      assert.equal((await request(owner, "/integrations/connections", "POST", { providerKey: "quo", label: "duplicate", capabilities: [] })).status, 400);
      quo = await connection(owner, quo.id);
      assert.equal((await request(owner, `/integrations/connections/${quo.id}/resume`, "POST", { expectedVersion: quo.version })).status, 200);
      assert.equal((await request(owner, "/connectors/configs/" + quo.id, "PATCH", { config: { quo: { apiKey: "********" } } })).status, 200);
      const [stored] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, quo.id)); assert.equal(readQuoApiKey(stored!.config, key), "synthetic-quo-api-key");
    });
    await suite.test("administrative credential edits roll back when their audit cannot be recorded", async () => {
      const current = await connection(owner, quo.id);
      await pool.query("create function synthetic_fail_integration_audit() returns trigger language plpgsql as $$ begin if new.action = 'integration.updated' then raise exception 'synthetic audit failure'; end if; return new; end $$");
      await pool.query("create trigger synthetic_integration_audit_failure before insert on audit_logs for each row execute function synthetic_fail_integration_audit()");
      try {
        const rejected = await request(owner, `/integrations/connections/${quo.id}`, "PATCH", { expectedVersion: current.version, label: "Must roll back", credentials: { apiKey: "synthetic-rejected-secret" } });
        assert.equal(rejected.status, 500); assert.ok(!(await rejected.text()).includes("synthetic-rejected-secret"));
        const unchanged = await connection(owner, quo.id); assert.equal(unchanged.label, current.label); assert.equal(unchanged.version, current.version);
        const [stored] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, quo.id)); assert.equal(readQuoApiKey(stored!.config, key), "synthetic-quo-api-key");
      } finally {
        await pool.query("drop trigger synthetic_integration_audit_failure on audit_logs");
        await pool.query("drop function synthetic_fail_integration_audit()");
      }
    });
    await suite.test("a credential test racing with disconnect cannot restore credentials or erase history", async () => {
      let entered!: () => void; let release!: () => void;
      const entering = new Promise<void>((done) => { entered = done; });
      const released = new Promise<void>((done) => { release = done; });
      waitForQuo = async () => { entered(); await released; };
      const testing = request(owner, `/integrations/connections/${quo.id}/test`, "POST");
      await entering;
      try { assert.equal((await request(owner, "/connectors/configs/" + quo.id, "DELETE")).status, 200); }
      finally { release(); }
      assert.equal((await testing).status, 409);
      waitForQuo = undefined;
      quo = await connection(owner, quo.id); assert.equal(quo.operation, "disconnected");
      assert.equal((await pool.query("select id from communication_conversations where connector_config_id=$1", [quo.id])).rowCount, 1);
      assert.ok(!JSON.stringify((await pool.query("select config from connector_configs where id=$1", [quo.id])).rows).includes("enc:v1:"));
      assert.equal((await pool.query("select id from oauth_tokens where connector_config_id=$1", [quo.id])).rowCount, 0);
      assert.equal((await request(owner, `/integrations/connections/${quo.id}/resume`, "POST", { expectedVersion: quo.version })).status, 400);
      const saved = await request(owner, `/integrations/connections/${quo.id}`, "PATCH", { expectedVersion: quo.version, credentials: { apiKey: "synthetic-reconnected-key" } }); assert.equal(saved.status, 200);
      quoPhoneId = "PN-other-account";
      const mismatch = await request(owner, `/integrations/connections/${quo.id}/test`, "POST"); assert.equal(mismatch.status, 400); assert.ok((await mismatch.text()).includes("integration_account_mismatch"));
      assert.equal((await connection(owner, quo.id)).operation, "disconnected");
      quoPhoneId = "PN-synthetic";
      assert.equal((await request(owner, `/integrations/connections/${quo.id}/test`, "POST")).status, 200);
      assert.equal((await connection(owner, quo.id)).operation, "active");
      const verified = await connection(owner, quo.id);
      assert.equal((await request(owner, `/integrations/connections/${quo.id}`, "PATCH", { expectedVersion: verified.version, credentials: { apiKey: "synthetic-replacement-key" } })).status, 200);
      await assert.rejects(() => assertIntegrationUse(db, workspace.id, quo.id, "communications.sync"), /integration_credential_test_required/);
      assert.equal((await request(owner, `/integrations/connections/${quo.id}/test`, "POST")).status, 200);
      rejectQuo = true;
      const failed = await request(owner, `/integrations/connections/${quo.id}/test`, "POST"); assert.equal(failed.status, 400); assert.ok(!(await failed.text()).includes("synthetic-provider-error-with-secret"));
      rejectQuo = false;
    });
    await suite.test("OAuth state is session-bound, single-use, fenced by lifecycle and encrypted at rest", async () => {
      const ads = await create(owner, "google_ads", ["ads.read"]);
      const otherSession = await login(ownerRecord.user.email, workspace.id, owner.membershipId, owner.userId);
      async function start() {
        const response = await request(owner, `/integrations/connections/${ads.id}/oauth`, "POST"); assert.equal(response.status, 200);
        const url = new URL(((await response.json()) as { authorizationUrl: string }).authorizationUrl);
        assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/adwords");
        return url.searchParams.get("state")!;
      }
      const state = await start(); const before = providerRequests;
      assert.equal((await request(otherSession, `/connectors/google/callback?code=synthetic-code&state=${state}`)).status, 400); assert.equal(providerRequests, before);
      const callback = await request(owner, `/connectors/google/callback?code=synthetic-code&state=${state}`); assert.equal(callback.status, 302, await callback.clone().text()); assert.ok(callback.headers.get("location")!.startsWith("http://localhost:3000/"));
      const [token] = await db.select().from(oauthTokens).where(eq(oauthTokens.connectorConfigId, ads.id)); assert.ok(token!.accessToken.startsWith("enc:v1:")); assert.equal(decryptSecret(token!.refreshToken, key), "synthetic-oauth-refresh");
      assert.equal((await request(owner, `/connectors/google/callback?code=synthetic-replay&state=${state}`)).status, 400);
      const pending = await start(); const current = await connection(owner, ads.id);
      await request(owner, `/integrations/connections/${ads.id}/disconnect`, "POST", { expectedVersion: current.version });
      const count = providerRequests;
      assert.equal((await request(owner, `/connectors/google/callback?code=synthetic-late-code&state=${pending}`)).status, 400); assert.equal(providerRequests, count);
      assert.equal((await pool.query("select id from oauth_tokens where connector_config_id=$1", [ads.id])).rowCount, 0);
      const expiredState = await start();
      await pool.query("update integration_oauth_states set expires_at=now()-interval '1 minute' where connector_config_id=$1 and consumed_at is null", [ads.id]);
      assert.equal((await request(owner, `/connectors/google/callback?code=synthetic-expired&state=${expiredState}`)).status, 400);
      const audit = await request(owner, `/integrations/connections/${ads.id}/activity`); assert.equal(audit.status, 200); assert.ok((await audit.text()).includes("integration.oauth.connected"));
      const serializedLogs = logs.join("\n");
      for (const secret of ["synthetic-code", "synthetic-oauth-access", "synthetic-oauth-refresh", "synthetic-quo-api-key", state, pending]) assert.ok(!serializedLogs.includes(secret));
    });
    await suite.test("shared management OAuth returns to standalone CRM without requiring a Portal", async () => {
      const ads = await create(owner, "google_ads", ["ads.read"]);
      const previous = { nodeEnv: apiEnv.nodeEnv, workspacePublicUrl: apiEnv.workspacePublicUrl, crmPublicUrl: apiEnv.crmPublicUrl, googleRedirectUri: apiEnv.googleRedirectUri };
      apiEnv.nodeEnv = "production"; apiEnv.workspacePublicUrl = undefined; apiEnv.crmPublicUrl = "https://crm.example.test"; apiEnv.googleRedirectUri = "https://crm.example.test/api/connectors/google/callback";
      try {
        const start = await request(owner, `/integrations/connections/${ads.id}/oauth`, "POST", { returnApp: "crm" }); assert.equal(start.status, 200);
        const state = new URL(((await start.json()) as { authorizationUrl: string }).authorizationUrl).searchParams.get("state")!;
        const callback = await request(owner, `/connectors/google/callback?code=synthetic-standalone&state=${state}`); assert.equal(callback.status, 302); assert.ok(callback.headers.get("location")!.startsWith("https://crm.example.test/"));
        assert.equal((await request(owner, `/integrations/connections/${ads.id}/oauth`, "POST", { returnApp: "workspace" })).status, 400);
        assert.equal((await request(owner, `/integrations/connections/${ads.id}/oauth`, "POST", { returnApp: "https://untrusted.example.test" })).status, 400);
      } finally { Object.assign(apiEnv, previous); }
    });
    await suite.test("Slack signatures are bound to the installation, not merely to any saved app secret", async () => {
      const response = await request(owner, "/integrations/connections", "POST", { providerKey: "slack", label: "Slack A", credentials: { clientId: "client-a", clientSecret: "synthetic-client-a-secret", signingSecret: "synthetic-sign-a" }, capabilities: ["slack.receive"] });
      assert.equal(response.status, 200); const slack = ((await response.json()) as { connection: IntegrationConnection }).connection;
      await pool.query("update connector_configs set status='connected',enabled=true,config=config || '{\"slackTeamId\":\"team-a\"}'::jsonb where id=$1", [slack.id]);
      const [other] = await db.insert(connectorConfigs).values({ workspaceId: legacyWorkspace, connectorKey: "slack", label: "Slack B", enabled: true, status: "connected", config: { slackTeamId: "team-b", slackApp: { signingSecret: encryptSecret("synthetic-sign-b", key) } } }).returning();
      await pool.query("insert into integration_app_grants(workspace_id,connector_config_id,app_key,enabled,capabilities) values($1,$2,'crm',true,'[\"slack.receive\"]')", [legacyWorkspace, other!.id]);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const body = JSON.stringify({ type: "event_callback", team_id: "team-b", event: { type: "message", text: "Synthetic", channel: "channel-b", ts: "1.0" } });
      async function event(secret: string) {
        return fetch(`${base}/connectors/slack/events`, { method: "POST", headers: { "content-type": "application/json", "x-slack-request-timestamp": timestamp, "x-slack-signature": `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}` }, body });
      }
      assert.equal((await event("synthetic-sign-a")).status, 403);
      assert.equal((await event("synthetic-sign-b")).status, 200);
      const { getSlackBotToken } = await import("../slack/slack.service.js");
      await assert.rejects(() => getSlackBotToken(db, slack.id, key), /integration_capability_denied/);
    });
    await suite.test("Calendar workspace pause defers processing while preserving individual connections", async () => {
      const created = await request(owner, "/integrations/connections", "POST", { providerKey: "google_calendar", label: "Synthetic Calendar app", credentials: { clientId: "calendar-client", clientSecret: "calendar-secret", publicUrl: "https://crm.example.test" }, capabilities: ["calendar.sync"] });
      assert.equal(created.status, 200); const calendar = ((await created.json()) as { connection: IntegrationConnection }).connection;
      const env = { googleCalendarPollMinutes: 5, secretsEncryptionKey: key, publicAppUrl: "https://crm.example.test" };
      assert.equal(isCalendarConfigured(await resolveCalendarEnv(db, workspace.id, env)), true);
      const revoked = await request(owner, `/integrations/connections/${calendar.id}/grants/crm`, "PATCH", { expectedVersion: calendar.version, enabled: false, capabilities: [] }); assert.equal(revoked.status, 200);
      assert.equal(isCalendarConfigured(await resolveCalendarEnv(db, workspace.id, env)), false);
      assert.equal((await pool.query("select id from calendar_connections where workspace_id=$1", [workspace.id])).rowCount, 2);
      await assert.rejects(() => assertIntegrationUse(db, workspace.id, calendar.id, "calendar.sync"), /integration_capability_denied/);
      const [pendingJob] = (await pool.query("insert into calendar_jobs(workspace_id,connection_id,kind,dedupe_key) select workspace_id,id,'activity','synthetic-pending-after-revocation' from calendar_connections where workspace_id=$1 and membership_id=$2 returning id", [workspace.id, owner.membershipId])).rows;
      const { runCalendarJobs } = await import("../calendar/calendar.runner.js");
      const beforeNetwork = providerRequests;
      await runCalendarJobs(db, env, { info() {}, error() {} });
      const deferred = (await pool.query("select state,attempts,lease_token from calendar_jobs where id=$1", [pendingJob.id])).rows[0];
      assert.equal(deferred.state, "retry"); assert.equal(deferred.attempts, 0); assert.equal(deferred.lease_token, null); assert.equal(providerRequests, beforeNetwork);
      const current = await connection(owner, calendar.id);
      assert.equal((await request(owner, `/integrations/connections/${calendar.id}/disconnect`, "POST", { expectedVersion: current.version })).status, 200);
      const disconnected = await connection(owner, calendar.id);
      const restored = await request(owner, `/integrations/connections/${calendar.id}`, "PATCH", { expectedVersion: disconnected.version, credentials: { clientId: "calendar-client", clientSecret: "synthetic-new-calendar-secret" } });
      assert.equal(restored.status, 200); assert.equal((await connection(owner, calendar.id)).operation, "active");
      // Re-entering app credentials does not authorize a grant or a different user's calendar.
      assert.equal(isCalendarConfigured(await resolveCalendarEnv(db, workspace.id, env)), false);
    });
    await suite.test("Jobber reads, projections, cached analytics and disabled apps respect the grant", async () => {
      const created = await request(owner, "/integrations/connections", "POST", { providerKey: "jobber", label: "Synthetic Jobber", credentials: { clientId: "jobber-client", clientSecret: "synthetic-jobber-secret" }, capabilities: ["jobber.read"] });
      assert.equal(created.status, 200); const jobber = ((await created.json()) as { connection: IntegrationConnection }).connection;
      await pool.query("update connector_configs set status='connected',enabled=true where id=$1", [jobber.id]);
      await pool.query("insert into jobber_clients(workspace_id,connector_config_id,jobber_id,name) values($1,$2,'client-synthetic','Synthetic client')", [workspace.id, jobber.id]);
      await pool.query("insert into jobber_requests(workspace_id,connector_config_id,jobber_id,title) values($1,$2,'request-synthetic','Synthetic request')", [workspace.id, jobber.id]);
      assert.equal((await request(owner, `/connectors/jobber/configs/${jobber.id}/data?entity=clients`)).status, 200);
      const { runAnalyticsQuery } = await import("../analytics/analytics.query-engine.js");
      const { analyticsQuerySchema } = await import("../analytics/analytics.validators.js");
      const input = analyticsQuerySchema.parse({ dataset: "jobber_sales_funnel", metrics: ["jobber_requests_received"] });
      await runAnalyticsQuery(db, input, { workspaceId: workspace.id, membershipId: owner.membershipId, scope: "workspace" });
      await assert.rejects(() => assertIntegrationUse(db, workspace.id, jobber.id, "jobber.project"), /integration_capability_denied/);
      const before = providerRequests;
      assert.equal((await request(owner, `/integrations/connections/${jobber.id}/grants/crm`, "PATCH", { expectedVersion: jobber.version, enabled: false, capabilities: [] })).status, 200);
      assert.equal((await request(owner, `/connectors/jobber/configs/${jobber.id}/data?entity=clients`)).status, 403);
      await assert.rejects(() => runAnalyticsQuery(db, input, { workspaceId: workspace.id, membershipId: owner.membershipId, scope: "workspace" }), /integration_capability_denied/);
      await db.update(workspaceApps).set({ status: "disabled" }).where(eq(workspaceApps.workspaceId, workspace.id));
      quo = await connection(owner, quo.id);
      assert.equal((await request(owner, `/integrations/connections/${quo.id}/grants/crm`, "PATCH", { expectedVersion: quo.version, enabled: true, capabilities: ["communications.sync"] })).status, 400);
      assert.equal((await request(owner, "/communications/sync/quo", "POST", { connectorConfigId: quo.id, limit: 5 })).status, 403);
      assert.equal(providerRequests, before);
    });
    await suite.test("Google Local Services uses Ads OAuth and the documented GET/report contract, paginates, isolates the account and reimports idempotently", async () => {
      await pool.query("update workspace_apps set status='enabled' where workspace_id=$1 and app_key='crm'", [workspace.id]);
      const created = await request(owner, "/integrations/connections", "POST", { providerKey: "google_local_services", label: "Synthetic LSA", credentials: { managerId: "123-456-7890", customerId: "987-654-3210" }, capabilities: ["local_services.read"] });
      assert.equal(created.status, 200, await created.clone().text());
      const lsa = ((await created.json()) as { connection: IntegrationConnection }).connection;
      const started = await request(owner, "/connectors/oauth/initiate", "POST", { connectorConfigId: lsa.id });
      assert.equal(started.status, 200, await started.clone().text());
      const auth = new URL(((await started.json()) as { authorizationUrl: string }).authorizationUrl);
      assert.equal(auth.searchParams.get("scope"), "https://www.googleapis.com/auth/adwords");
      const callback = await request(owner, `/connectors/google/callback?code=synthetic-gls-code&state=${auth.searchParams.get("state")}`);
      assert.equal(callback.status, 302);
      expireGlsToken = true;
      for (let repeat = 0; repeat < 2; repeat++) {
        const synced = await request(owner, `/connectors/configs/${lsa.id}/sync`, "POST", {});
        assert.equal(synced.status, 200, await synced.clone().text());
        assert.equal(((await synced.json()) as { imported: number }).imported, 2);
      }
      const rows = (await pool.query("select source_id,status,arrived_at,contact_name from acquisition_leads where connector_config_id=$1 order by source_id", [lsa.id])).rows;
      assert.equal(rows.length, 2); assert.ok(rows.every((row) => row.status === "arrived"));
      assert.equal(rows[0].arrived_at.toISOString(), "2026-10-01T10:00:00.000Z");
      assert.equal(rows[1].contact_name, "Synthetic message customer");
      const before = providerRequests;
      const current = await connection(owner, lsa.id);
      await request(owner, `/integrations/connections/${lsa.id}/grants/crm`, "PATCH", { expectedVersion: current.version, enabled: false, capabilities: [] });
      assert.equal((await request(owner, `/connectors/configs/${lsa.id}/sync`, "POST", {})).status, 403);
      assert.equal(providerRequests, before);
    });
    await suite.test("Workspace and CRM browser flows", { skip: process.env.INTEGRATIONS_BROWSER_TEST !== "true" ? "Run test:integrations:browser for browser coverage" : false, timeout: 120_000 }, async () => {
      await db.update(workspaceApps).set({ status: "enabled" }).where(eq(workspaceApps.workspaceId, workspace.id));
      const { checkIntegrationBrowsers } = await import(pathToFileURL(resolve(import.meta.dirname, "../../../../../scripts/integration-browser-checks.mjs")).href);
      await checkIntegrationBrowsers({ apiBase: base, client: owner });
    });
    await suite.test("rollout flag hides new administration and preserves legacy administration", async () => {
      apiEnv.integrationHubEnabled = false;
      try {
        assert.equal((await request(owner, "/integrations")).status, 404);
        assert.equal((await request(owner, "/connectors/configs")).status, 200);
        const context = await request(owner, `/workspaces/${workspace.id}/apps`);
        assert.equal(((await context.json()) as { context: { features: { integrationHub: boolean } } }).context.features.integrationHub, false);
      } finally { apiEnv.integrationHubEnabled = true; }
    });
  } finally {
    suite.mock.restoreAll();
    if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    await pool.end();
  }
});
