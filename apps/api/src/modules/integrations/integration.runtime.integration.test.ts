import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

const url = process.env.INTEGRATIONS_RUNTIME_TEST_DATABASE_URL;
test("Persistent integration runtime: HTTP, PostgreSQL, leases, restart and native Jobber executor", { skip: url ? false : "Run pnpm test:integrations:runtime", timeout: 180_000 }, async (suite) => {
  const address = new URL(url!); assert.ok(["localhost", "127.0.0.1"].includes(address.hostname)); assert.equal(address.pathname, "/scalyns_integrations_runtime_test");
  process.env.DATABASE_URL = url; process.env.SECRETS_ENCRYPTION_KEY = "synthetic-runtime-encryption-key";
  const { db, pool, seedCore, createDefaultPipeline, connectorConfigs, integrationJobs, oauthTokens, workspaceApps, workspaceMemberships, membershipAppGrants, workspaces, users } = await import("@scalyns/db");
  const { eq } = await import("drizzle-orm"); const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { loadApiEnv } = await import("../../shared/env.js"); const { createApiServer } = await import("../../server.js");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js"); const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { encryptSecret } = await import("../../shared/crypto/secrets.js");
  const { claimIntegrationJob, withIntegrationLease, finishIntegrationJob } = await import("./integration.queue.js");
  const { runIntegrationJobs, scheduleIntegrationSyncs, integrationRetryDelay } = await import("./integration.runner.js");
  const { createAuditLog } = await import("../audit/audit.repository.js");
  const key = process.env.SECRETS_ENCRYPTION_KEY!;
  const env = loadApiEnv({ DATABASE_URL: url, NODE_ENV: "test", COOKIE_SECURE: "false", CSRF_SECRET: "synthetic-runtime-csrf-key", SECRETS_ENCRYPTION_KEY: key, INTEGRATION_RUNTIME_ENABLED: "true", INTERNAL_JOB_TOKEN: "synthetic-native-worker", AUTH_RATE_LIMIT_MAX: "1000" });
  const logs: string[] = []; const logger = { info: (value: string) => logs.push(value), error: (value: string) => logs.push(value) };
  const server = createApiServer({ env, logger }); let base = ""; const fetcher = globalThis.fetch;
  type Scenario = { accountId: string; mode: "ok" | "rate" | "error" | "unauthorized"; pages: number; jobStatus: string; calls: number; wait?: () => Promise<void> };
  type Client = { workspaceId: string; membershipId: string; userId: string; connectionId: string; cookie: string; csrf: string; scenario: Scenario };
  const scenarios = new Map<string, Scenario>();
  async function http(client: Partial<Client>, path: string, method = "GET", body?: unknown, internal = false) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (client.cookie) headers.cookie = client.cookie;
    if (client.csrf) headers["x-csrf-token"] = client.csrf;
    if (client.workspaceId) headers["x-workspace-id"] = client.workspaceId;
    if (internal) headers.authorization = "Bearer synthetic-native-worker";
    return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25_000) });
  }
  async function makeClient(): Promise<Client> {
    const [workspace] = await db.insert(workspaces).values({ name: "Synthetic runtime workspace", slug: randomUUID() }).returning();
    const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
    const [user] = await db.insert(users).values({ email: `${randomUUID()}@example.test`, name: "Synthetic owner", passwordHash: await hashPassword("synthetic-test-password") }).returning();
    const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
    await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
    await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: membership!.id, appKey: "crm" });
    await createDefaultPipeline(db, { workspaceId: workspace!.id, createdByMembershipId: membership!.id });
    const login = await http({}, "/auth/login", "POST", { email: user!.email, password: "synthetic-test-password" }); assert.equal(login.status, 200);
    const client: Client = { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id, connectionId: "", cookie: login.headers.getSetCookie()[0]!.split(";")[0]!, csrf: "", scenario: { accountId: `account-${workspace!.id}`, mode: "ok", pages: 1, jobStatus: "active", calls: 0 } };
    client.csrf = ((await (await http(client, "/auth/csrf")).json()) as { csrfToken: string }).csrfToken;
    const created = await http(client, "/integrations/connections", "POST", { providerKey: "jobber", label: "Synthetic Jobber", credentials: { clientId: "synthetic-client", clientSecret: "synthetic-secret" }, capabilities: ["jobber.read", "jobber.sync", "jobber.project"] }); assert.equal(created.status, 200, await created.clone().text());
    client.connectionId = ((await created.json()) as { connection: { id: string } }).connection.id;
    await pool.query("update connector_configs set enabled=true,status='connected',config=config || $2::jsonb where id=$1", [client.connectionId, JSON.stringify({ jobber: { account: { id: client.scenario.accountId } } })]);
    await db.insert(oauthTokens).values({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, provider: "jobber", accessToken: encryptSecret(`access-${client.connectionId}`, key)!, refreshToken: encryptSecret(`refresh-${client.connectionId}`, key)! });
    scenarios.set(`access-${client.connectionId}`, client.scenario); scenarios.set(`renewed-${client.connectionId}`, client.scenario);
    return client;
  }
  async function enqueue(client: Client, requestId = randomUUID(), legacy = false) {
    const response = await http(client, legacy ? `/connectors/configs/${client.connectionId}/sync` : `/integrations/connections/${client.connectionId}/sync`, "POST", { requestId });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as { jobId: string; queued: boolean; state: string };
  }
  async function getJob(id: string) { return (await db.select().from(integrationJobs).where(eq(integrationJobs.id, id)))[0]!; }
  async function makeDue(id: string) { await pool.query("update integration_jobs set run_after=now()-interval '1 second' where id=$1", [id]); }
  async function drain() { const response = await http({}, "/internal/jobs/integration-queue", "POST", undefined, true); assert.equal(response.status, 200, await response.clone().text()); return response.json() as Promise<{ processed: number }>; }
  try {
    for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") }); await seedCore();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done)); const bound = server.address(); assert.ok(bound && typeof bound !== "string"); base = `http://127.0.0.1:${bound.port}`;
    suite.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const target = String(input);
      if (target.startsWith(base)) return fetcher(input, init);
      if (target === "https://api.getjobber.com/api/oauth/token") {
        const body = new URLSearchParams(String(init?.body)); const id = (body.get("refresh_token") ?? "").replace("refresh-", "");
        return Response.json({ access_token: `renewed-${id}`, refresh_token: `rotated-${id}`, expires_in: 3600 });
      }
      assert.equal(target, "https://api.getjobber.com/api/graphql", "Unexpected external request");
      const token = new Headers(init?.headers).get("authorization")!.replace("Bearer ", "");
      const scenario = scenarios.get(token); assert.ok(scenario, "Only synthetic provider credentials may be used"); scenario.calls++;
      if (scenario.wait) await scenario.wait();
      if (scenario.mode === "rate") return Response.json({}, { status: 429, headers: { "retry-after": "120" } });
      if (scenario.mode === "error") return Response.json({ errors: [{ message: "synthetic-private-provider-body-do-not-log" }] }, { status: 500 });
      if (scenario.mode === "unauthorized" && token.startsWith("access-")) return Response.json({}, { status: 401 });
      const query = (JSON.parse(String(init?.body)) as { query: string }).query;
      if (query.includes("account {")) return Response.json({ data: { account: { id: scenario.accountId, name: "Synthetic account" } } });
      const field = /\{\s*(clients|requests|jobs|visits|invoices)\(first:/.exec(query)?.[1]; assert.ok(field);
      const after = /after:\s*"cursor-(\d+)"/.exec(query); const page = after ? Number(after[1]) + 1 : 1;
      const now = new Date().toISOString();
      const common = { id: `${field}-${field === "clients" ? page : 1}`, name: "Synthetic customer", title: "Synthetic request", createdAt: now, updatedAt: now, defaultEmails: ["synthetic.customer@example.test"], phones: [{ number: "+15005550006" }], contactName: "Synthetic customer", email: "synthetic.customer@example.test", phone: "+15005550006", client: { id: "clients-1", name: "Synthetic customer" }, jobStatus: scenario.jobStatus, jobType: "one_off", total: 125, source: "Synthetic provider" };
      return Response.json({ data: { [field]: { nodes: [common], pageInfo: { hasNextPage: field === "clients" && page < scenario.pages, endCursor: `cursor-${page}` } } } });
    });

    await suite.test("enqueue is durable, serialized and idempotent even after completion", async () => {
      const client = await makeClient(); const requestId = randomUUID();
      const responses = await Promise.all(Array.from({ length: 6 }, () => enqueue(client, requestId)));
      assert.equal(new Set(responses.map((entry) => entry.jobId)).size, 1); assert.equal(client.scenario.calls, 0);
      const differentRequest = await enqueue(client); assert.equal(differentRequest.jobId, responses[0]!.jobId);
      assert.equal((await http(client, "/internal/jobs/integration-queue", "POST")).status, 401);
      assert.equal((await drain()).processed, 1);
      assert.equal((await getJob(responses[0]!.jobId)).state, "succeeded");
      const count = client.scenario.calls; assert.equal((await enqueue(client, requestId)).jobId, responses[0]!.jobId); assert.equal((await drain()).processed, 0); assert.equal(client.scenario.calls, count);
      assert.equal((await pool.query("select id from jobber_clients where workspace_id=$1", [client.workspaceId])).rowCount, 1);
      const history = await http(client, `/integrations/connections/${client.connectionId}/runtime`); const serialized = await history.text();
      assert.ok(serialized.includes("integration.sync.succeeded")); assert.ok(serialized.includes("native-integration-worker"));
      assert.ok(!serialized.includes("leaseToken")); assert.ok(!serialized.includes("access-"));
      const events = (await pool.query("select version,correlation_id,causation_id from integration_events where job_id=$1 and type='integration.sync.started'", [responses[0]!.jobId])).rows;
      assert.equal(events[0].version, 1); assert.ok(events[0].correlation_id); assert.ok(events[0].causation_id);
    });
    await suite.test("leases prevent concurrent claims and recover an interrupted process with fencing", async () => {
      const client = await makeClient(); const queued = await enqueue(client);
      const claims = await Promise.all([claimIntegrationJob(db), claimIntegrationJob(db), claimIntegrationJob(db)]); const first = claims.find(Boolean)!;
      assert.equal(claims.filter(Boolean).length, 1);
      await pool.query("update connector_configs set runtime_lease_until=now()-interval '1 second' where id=$1", [client.connectionId]);
      await pool.query("update integration_jobs set lease_until=now()-interval '1 second' where id=$1", [queued.jobId]);
      const recovered = await claimIntegrationJob(db); assert.ok(recovered); assert.notEqual(recovered.token, first.token); assert.equal(recovered.job.attempts, 2);
      await assert.rejects(() => withIntegrationLease(db, first, async (database) => createAuditLog(database, { action: "should.not.commit", resourceType: "test", workspaceId: client.workspaceId })), /integration_lease_lost/);
      assert.equal(await finishIntegrationJob(db, first, { state: "succeeded", attemptState: "succeeded" }), false);
      await withIntegrationLease(db, recovered, async () => undefined);
      await finishIntegrationJob(db, recovered, { state: "succeeded", attemptState: "succeeded" });
      await db.update(connectorConfigs).set({ lastSyncAt: new Date() }).where(eq(connectorConfigs.id, client.connectionId));
      assert.equal((await pool.query("select state from integration_job_attempts where job_id=$1 order by attempt", [queued.jobId])).rows[0].state, "abandoned");
    });
    await suite.test("pagination commits checkpoints and continues without re-reading completed entities", async () => {
      const client = await makeClient(); client.scenario.pages = 11;
      const queued = await enqueue(client, randomUUID(), true); await drain();
      let job = await getJob(queued.jobId); assert.equal(job.state, "retry"); assert.equal(job.lastErrorCode, "integration_checkpoint_pending"); assert.equal(job.failures, 0);
      assert.equal((await pool.query("select last_cursor from jobber_sync_state where connector_config_id=$1 and entity='clients'", [client.connectionId])).rows[0].last_cursor, "cursor-10");
      const count = client.scenario.calls; await makeDue(job.id); await drain(); job = await getJob(job.id);
      assert.equal(job.state, "succeeded"); assert.equal(client.scenario.calls - count, 2); assert.equal((await pool.query("select id from jobber_clients where connector_config_id=$1", [client.connectionId])).rowCount, 11);
      client.scenario.jobStatus = "completed"; const next = await enqueue(client); await drain();
      // A new reconciliation cycle starts at page one rather than ignoring old status changes.
      await makeDue(next.jobId); await drain();
      assert.equal((await pool.query("select job_status from jobber_jobs where connector_config_id=$1", [client.connectionId])).rows[0].job_status, "completed");
    });
    await suite.test("pause during a provider request blocks persistence and survives the next worker invocation", async () => {
      const client = await makeClient(); const queued = await enqueue(client);
      let entered!: () => void; let release!: () => void; const entering = new Promise<void>((done) => { entered = done; }); const released = new Promise<void>((done) => { release = done; });
      client.scenario.wait = async () => { entered(); await released; };
      const executing = drain(); await entering;
      const current = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      try { assert.equal((await http(client, `/integrations/connections/${client.connectionId}/pause`, "POST", { expectedVersion: current.version })).status, 200); }
      finally { release(); }
      await executing; client.scenario.wait = undefined;
      const deferred = await getJob(queued.jobId); assert.equal(deferred.state, "retry"); assert.equal(deferred.failures, 0); assert.equal((await pool.query("select id from jobber_clients where connector_config_id=$1", [client.connectionId])).rowCount, 0);
      await makeDue(queued.jobId); const count = client.scenario.calls; assert.equal((await drain()).processed, 0); assert.equal(client.scenario.calls, count);
      const paused = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      await http(client, `/integrations/connections/${client.connectionId}/resume`, "POST", { expectedVersion: paused.version }); await drain(); assert.equal((await getJob(queued.jobId)).state, "succeeded");
    });
    await suite.test("record and checkpoint persistence roll back together after a database failure", async () => {
      const client = await makeClient(); const queued = await enqueue(client);
      await pool.query("create function synthetic_fail_jobber_persistence() returns trigger language plpgsql as $$ begin raise exception 'synthetic persist failure'; end $$");
      await pool.query("create trigger synthetic_fail_jobber before insert on jobber_clients for each row execute function synthetic_fail_jobber_persistence()");
      try { await drain(); assert.equal((await getJob(queued.jobId)).state, "retry"); assert.equal((await pool.query("select id from jobber_sync_state where connector_config_id=$1", [client.connectionId])).rowCount, 0); }
      finally { await pool.query("drop trigger synthetic_fail_jobber on jobber_clients"); await pool.query("drop function synthetic_fail_jobber_persistence()"); }
      await makeDue(queued.jobId); await drain(); assert.equal((await getJob(queued.jobId)).state, "succeeded");
    });
    await suite.test("rate limits are persisted, retries are bounded and the scheduler does not bypass a dead job", async () => {
      const client = await makeClient(); client.scenario.mode = "rate"; const queued = await enqueue(client);
      await drain(); const limited = await getJob(queued.jobId); assert.equal(limited.state, "retry"); assert.equal(limited.lastErrorCode, "integration_rate_limited"); assert.ok(limited.runAfter.getTime() > Date.now() + 110_000); assert.ok(integrationRetryDelay(0, 120_000) >= 120_000);
      await db.update(integrationJobs).set({ maxFailures: 1 }).where(eq(integrationJobs.id, queued.jobId)); await makeDue(queued.jobId); await drain();
      const dead = await getJob(queued.jobId); assert.equal(dead.state, "dead");
      assert.equal((await scheduleIntegrationSyncs(db, { batchSize: 100, intervalMinutes: 15 })).queued, 0);
      assert.equal((await http(client, `/integrations/connections/${client.connectionId}/sync`, "POST", { requestId: randomUUID() })).status, 409);
      client.scenario.mode = "ok";
      assert.equal((await http(client, `/integrations/jobs/${dead.id}/retry`, "POST", { expectedVersion: dead.version - 1 })).status, 409);
      assert.equal((await http(client, `/integrations/jobs/${dead.id}/retry`, "POST", { expectedVersion: dead.version })).status, 200); await drain(); assert.equal((await getJob(dead.id)).state, "succeeded");
    });
    await suite.test("token refresh and configured projections remain idempotent on native replays", async () => {
      const client = await makeClient(); client.scenario.mode = "unauthorized";
      await pool.query("update connector_configs set config=config || $2::jsonb where id=$1", [client.connectionId, JSON.stringify({ jobberOps: { automation: { enabled: true, ownerMembershipId: client.membershipId, markWonFromJobs: false } } })]);
      await enqueue(client); await drain();
      assert.equal((await pool.query("select id from leads where workspace_id=$1", [client.workspaceId])).rowCount, 1);
      await enqueue(client); await drain();
      assert.equal((await pool.query("select id from leads where workspace_id=$1", [client.workspaceId])).rowCount, 1);
      assert.equal((await pool.query("select id from contacts where workspace_id=$1", [client.workspaceId])).rowCount, 1);
      const token = (await pool.query("select access_token,refresh_token from oauth_tokens where connector_config_id=$1", [client.connectionId])).rows[0]; assert.ok(token.access_token.startsWith("enc:v1:")); assert.ok(token.refresh_token.startsWith("enc:v1:"));
    });
    await suite.test("legacy job-to-won projections retain their inline executor until domain effects are migrated", async () => {
      const client = await makeClient();
      client.scenario.jobStatus = "completed";
      await pool.query("update connector_configs set config=config || $2::jsonb where id=$1", [client.connectionId, JSON.stringify({ jobberOps: { automation: { enabled: true, ownerMembershipId: client.membershipId } } })]);
      const blocked = await http(client, `/integrations/connections/${client.connectionId}/sync`, "POST", {}); assert.equal(blocked.status, 400); assert.ok((await blocked.text()).includes("integration_legacy_effects_required")); assert.equal(client.scenario.calls, 0);
      const legacy = await http(client, `/connectors/configs/${client.connectionId}/sync`, "POST", {}); assert.equal(legacy.status, 200, await legacy.clone().text()); assert.equal(((await legacy.json()) as { queued?: boolean }).queued, undefined);
      assert.equal((await pool.query("select status from leads where workspace_id=$1 and record_kind='opportunity'", [client.workspaceId])).rows[0].status, "won");
      assert.equal((await pool.query("select id from integration_jobs where connector_config_id=$1", [client.connectionId])).rowCount, 0);
      await db.update(connectorConfigs).set({ lastSyncAt: null }).where(eq(connectorConfigs.id, client.connectionId));
      const scheduled = await scheduleIntegrationSyncs(db, { batchSize: 100, intervalMinutes: 15 }, env); assert.equal(scheduled.legacyProcessed, 1);
      assert.equal((await pool.query("select id from leads where workspace_id=$1 and record_kind='opportunity'", [client.workspaceId])).rowCount, 1);
      // Completed service history may classify a separate customer record; the opportunity itself stays unique.
      assert.equal((await pool.query("select id from leads where workspace_id=$1 and record_kind='customer'", [client.workspaceId])).rowCount, 1);
    });
    await suite.test("workspace, CSRF, grants and log redaction also apply to runtime operations", async () => {
      const client = await makeClient(); const foreign = await makeClient(); client.scenario.mode = "error";
      const queued = await enqueue(client); await drain();
      const history = await http(client, `/integrations/connections/${client.connectionId}/runtime`); assert.equal(history.status, 200); const raw = await history.text(); assert.ok(!raw.includes("synthetic-private-provider-body-do-not-log")); assert.ok(!logs.join("\n").includes("synthetic-private-provider-body-do-not-log"));
      assert.equal((await http(foreign, `/integrations/connections/${client.connectionId}/runtime`)).status, 404);
      assert.equal((await http(foreign, `/integrations/jobs/${queued.jobId}/retry`, "POST", { expectedVersion: (await getJob(queued.jobId)).version })).status, 404);
      assert.equal((await http({ ...client, csrf: "" }, `/integrations/connections/${client.connectionId}/sync`, "POST", {})).status, 403);
      const current = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      await http(client, `/integrations/connections/${client.connectionId}/grants/crm`, "PATCH", { expectedVersion: current.version, enabled: true, capabilities: ["jobber.read"] });
      await makeDue(queued.jobId); const count = client.scenario.calls; assert.equal((await drain()).processed, 0); assert.equal(client.scenario.calls, count);
      env.integrationRuntimeEnabled = false; assert.equal((await runIntegrationJobs(db, env, logger)).processed, 0); env.integrationRuntimeEnabled = true;
    });
    await suite.test("runtime browser operations", { skip: process.env.INTEGRATIONS_BROWSER_TEST !== "true" ? "Use --runtime --browser" : false, timeout: 90_000 }, async () => {
      const client = await makeClient();
      const { checkIntegrationRuntimeBrowsers } = await import(pathToFileURL(resolve(import.meta.dirname, "../../../../../scripts/integration-browser-checks.mjs")).href);
      await checkIntegrationRuntimeBrowsers({ apiBase: base, client, drain, forceFailure: async () => {
        client.scenario.mode = "error";
        await pool.query("update integration_jobs set max_failures=1 where connector_config_id=$1 and state='pending'", [client.connectionId]);
        await drain(); client.scenario.mode = "ok";
      } });
    });
  } finally {
    suite.mock.restoreAll(); if (server.listening) await new Promise<void>((done) => server.close(() => done())); await pool.end();
  }
});
