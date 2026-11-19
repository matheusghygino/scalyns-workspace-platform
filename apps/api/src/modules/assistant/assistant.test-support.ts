import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { ApiEnv } from "../../shared/env.js";

export const testDatabaseUrl = process.env.ASSISTANT_TEST_DATABASE_URL;
export async function assistantFixture(extraEnv: Partial<ApiEnv> = {}) {
  assert.ok(testDatabaseUrl, "Use scripts/test-assistant.mjs, never an application database");
  const address = new URL(testDatabaseUrl);
  assert.ok(["localhost", "127.0.0.1"].includes(address.hostname));
  assert.equal(address.pathname, "/scalyns_assistant_test");
  process.env.DATABASE_URL = testDatabaseUrl;
  const schema = await import("@scalyns/db");
  const { db, pool, seedCore } = schema;
  const { sql } = await import("drizzle-orm");
  const { readMigrationFiles } = await import("drizzle-orm/migrator");
  for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt >= 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
  for (const migration of readMigrationFiles({ migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") })) {
    await db.transaction(async (tx) => { for (const statement of migration.sql) if (statement.trim()) await tx.execute(sql.raw(statement)); });
  }
  await seedCore();
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js");
  const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { loadApiEnv } = await import("../../shared/env.js");
  const { createApiServer } = await import("../../server.js");
  const workspaces = await db.insert(schema.workspaces).values([{ name: "Synthetic A", slug: `assistant-a-${randomUUID()}` }, { name: "Synthetic B", slug: `assistant-b-${randomUUID()}` }]).returning();
  const a = workspaces[0]!.id; const b = workspaces[1]!.id;
  await db.insert(schema.workspaceApps).values([a, b].flatMap((workspaceId) => ["crm", "erp"].map((appKey) => ({ workspaceId, appKey }))));
  const rolesA = await copyDefaultRolesToWorkspace(db, a);
  const rolesB = await copyDefaultRolesToWorkspace(db, b);
  const passwordHash = await hashPassword("assistant-synthetic-password");
  async function member(role: string, workspaceId = a, label = role) {
    const user = (await db.insert(schema.users).values({ name: `Synthetic ${label}`, email: `${randomUUID()}@assistant.example.test`, passwordHash }).returning())[0]!;
    const membership = (await db.insert(schema.workspaceMemberships).values({ userId: user.id, workspaceId, roleId: (workspaceId === a ? rolesA : rolesB).get(role)!, visibilityScope: role === "member" ? "self" : role === "manager" ? "team" : "workspace" }).returning())[0]!;
    await db.insert(schema.membershipAppGrants).values(["crm", "erp"].map((appKey) => ({ appKey, grantedByMembershipId: membership.id, membershipId: membership.id, source: "bootstrap", workspaceId })));
    return { user, membership };
  }
  const records = { owner: await member("owner"), admin: await member("admin"), manager: await member("manager"), member: await member("member"), other: await member("member", a, "other"), viewer: await member("viewer"), foreign: await member("owner", b) };
  const logs: string[] = [];
  const env = { ...loadApiEnv({ DATABASE_URL: testDatabaseUrl, NODE_ENV: "test", CSRF_SECRET: "assistant-synthetic-csrf-key", SECRETS_ENCRYPTION_KEY: "assistant-synthetic-encryption-key", COOKIE_SECURE: "false", AUTH_RATE_LIMIT_MAX: "10000" }), ...extraEnv };
  const server = createApiServer({ env, logger: { info: (message) => logs.push(message), error: (message) => logs.push(message) } });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const bound = server.address(); assert.ok(bound && typeof bound !== "string");
  const base = `http://127.0.0.1:${bound.port}`;
  type Client = { cookie: string; workspaceId: string; csrf: string; userId: string; membershipId: string };
  async function request(client: Partial<Client>, path: string, method = "GET", body?: unknown) {
    return fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(client.cookie ? { cookie: client.cookie } : {}), ...(client.workspaceId ? { "x-workspace-id": client.workspaceId } : {}), ...(client.csrf ? { "x-csrf-token": client.csrf } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(30_000) });
  }
  async function login(record: typeof records.owner): Promise<Client> {
    const response = await request({}, "/auth/login", "POST", { email: record.user.email, password: "assistant-synthetic-password" });
    assert.equal(response.status, 200, await response.clone().text());
    const client = { cookie: response.headers.getSetCookie()[0]!.split(";")[0]!, csrf: "", workspaceId: record.membership.workspaceId, userId: record.user.id, membershipId: record.membership.id };
    client.csrf = (await (await request(client, "/auth/csrf")).json() as { csrfToken: string }).csrfToken;
    return client;
  }
  return { db, pool, schema, a, b, records, rolesA, env, logs, server, base, request, login, close: async () => { server.closeAllConnections(); await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done())); await pool.end(); } };
}
