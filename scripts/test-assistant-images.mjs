/* global AbortSignal, console, process, setTimeout */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fetch = (input, options = {}) => globalThis.fetch(input, { ...options, signal: AbortSignal.timeout(8000) });
const id = randomUUID().slice(0, 8);
const network = `scalyns-assistant-image-test-${id}`;
const containers = [];
let networkCreated = false;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function freePort() { const socket = createServer(); await new Promise((done) => socket.listen(0, "127.0.0.1", done)); const { port } = socket.address(); await new Promise((done) => socket.close(done)); return port; }
async function image(app, name) { const { version } = JSON.parse(await readFile(resolve(root, `apps/${app}/package.json`), "utf8")); return `matheushygino/${name}:v${version}`; }
async function run(name, args) { containers.push(name); await exec("docker", ["run", "--detach", "--rm", "--name", name, "--network", network, ...args]); }
async function waitFor(url, predicate = (response) => response.status === 200, timeout = 300_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    try { const response = await fetch(url); if (predicate(response)) return response; } catch {}
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${url}`);
    await sleep(400);
  }
}
const apiImage = await image("api", "scalyns-api");
const erpImage = await image("erp-web", "scalyns-erp-web");
const mcpImage = await image("mcp-server", "scalyns-mcp-server");
const pg = `scalyns-assistant-test-pg-${id}`;
const api = `scalyns-assistant-test-api-${id}`;
const erp = `scalyns-assistant-test-erp-${id}`;
const mcp = `scalyns-assistant-test-mcp-${id}`;
try {
  for (const tag of [apiImage, erpImage, mcpImage]) await exec("docker", ["image", "inspect", "--format", "{{.Id}}", tag]);
  const [apiPort, erpPort, mcpPort] = await Promise.all([freePort(), freePort(), freePort()]);
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const erpBase = `http://127.0.0.1:${erpPort}`;
  const mcpBase = `http://127.0.0.1:${mcpPort}`;
  await exec("docker", ["network", "create", network]); networkCreated = true;
  await run(pg, ["--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_USER=synthetic", "-e", "POSTGRES_PASSWORD=synthetic-image-only", "-e", "POSTGRES_DB=scalyns_assistant_image_test", "postgres:16-alpine"]);
  for (let retry = 0; ; retry++) {
    try { await exec("docker", ["exec", pg, "pg_isready", "-h", "127.0.0.1", "-U", "synthetic", "-d", "scalyns_assistant_image_test"]); break; }
    catch (error) { if (retry > 60) throw error; await sleep(250); }
  }
  await run(api, ["--publish", `127.0.0.1:${apiPort}:4000`, "-e", "NODE_ENV=production", "-e", "COOKIE_SECURE=false",
    "-e", `DATABASE_URL=postgresql://synthetic:synthetic-image-only@${pg}:5432/scalyns_assistant_image_test`,
    "-e", "CSRF_SECRET=synthetic-assistant-image-csrf-secret", "-e", "SECRETS_ENCRYPTION_KEY=synthetic-assistant-image-encryption-key",
    "-e", "INTERNAL_JOB_TOKEN=synthetic-assistant-image-worker-token", "-e", "ASSISTANT_ENABLED=true", "-e", "MCP_ENABLED=false",
    "-e", `TRUSTED_ORIGINS=${erpBase}`, "-e", `WORKSPACE_PUBLIC_URL=${apiBase}`,
    apiImage, "sh", "-c", "pnpm --filter @scalyns/db db:migrate && pnpm --filter @scalyns/db db:seed && pnpm --filter @scalyns/api start"]);
  const health = await waitFor(`${apiBase}/health`);
  const healthBody = await health.json();
  assert.ok(healthBody.version);
  const contract = await (await fetch(`${apiBase}/assistant-contract`)).json();
  assert.ok(contract.toolNames.includes("crm_prepare_reconciliation_contact_only_reclassify"));
  assert.ok(contract.toolNames.includes("crm_prepare_lead_archive"));
  assert.equal(contract.contractVersion, healthBody.contractVersion);
  assert.equal(contract.catalogHash, healthBody.catalogHash);
  const migration = await exec("docker", ["exec", pg, "psql", "-U", "synthetic", "-d", "scalyns_assistant_image_test", "-tAc", "select count(*) from information_schema.tables where table_name in ('assistant_conversations','assistant_messages','assistant_turns','assistant_actions','workspace_oauth_grants','oauth_artifacts','membership_app_grants','reconciliation_configs','reconciliation_events','reconciliation_cases','reconciliation_effects','reconciliation_scan_runs','reconciliation_notifications','jobber_quotes','worker_heartbeats')"]);
  assert.equal(migration.stdout.trim(), "15");

  await run(erp, ["--publish", `127.0.0.1:${erpPort}:80`, "-e", `SCALYNS_API_URL=${apiBase}`, "-e", `SCALYNS_PLATFORM_URL=${apiBase}`, erpImage]);
  await waitFor(`${erpBase}/health`);
  const erpConfig = await (await fetch(`${erpBase}/runtime-config.js`)).text();
  assert.ok(erpConfig.includes(apiBase)); assert.ok(!erpConfig.includes("synthetic-assistant-image-worker-token"));

  await run(mcp, ["--publish", `127.0.0.1:${mcpPort}:4010`, "-e", "NODE_ENV=test", "-e", "MCP_PORT=4010", "-e", "MCP_BIND_HOST=0.0.0.0",
    "-e", `MCP_RESOURCE_URL=${mcpBase}/mcp`, "-e", `MCP_AUTH_ISSUER=${mcpBase}/oauth`,
    "-e", `MCP_API_RESOURCE_URL=${mcpBase}/assistant-query`, "-e", `MCP_API_BASE_URL=${mcpBase}`,
    "-e", "MCP_API_CLIENT_ID=synthetic-mcp-adapter", "-e", "MCP_API_CLIENT_SECRET=synthetic-mcp-adapter-secret-only-for-images",
    mcpImage]);
  const mcpHealth = await waitFor(`${mcpBase}/health`);
  const mcpHealthBody = await mcpHealth.json();
  assert.equal(mcpHealthBody.version, "0.6.2");
  assert.ok(mcpHealthBody.contractVersion);
  assert.match(mcpHealthBody.catalogHash, /^[a-f0-9]{64}$/);
  const metadata = await waitFor(`${mcpBase}/.well-known/oauth-protected-resource/mcp`);
  const metadataBody = await metadata.json();
  assert.equal(metadataBody.resource, `${mcpBase}/mcp`);
  assert.deepEqual(metadataBody.authorization_servers, [`${mcpBase}/oauth`]);
  assert.ok(metadataBody.scopes_supported.includes("crm.leads.write"));
  assert.ok(metadataBody.scopes_supported.includes("erp.quotes.write"));
  assert.ok(metadataBody.scopes_supported.includes("crm.reconciliation.read"));
  assert.ok(metadataBody.scopes_supported.includes("crm.reconciliation.write"));
  const unauthenticated = await fetch(`${mcpBase}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(unauthenticated.status, 401);
  assert.ok(unauthenticated.headers.get("www-authenticate")?.includes("/.well-known/oauth-protected-resource/mcp"));

  const registration = await fetch(`${apiBase}/auth/register-owner`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Synthetic assistant owner", email: "assistant-image@example.test", password: "synthetic-assistant-password", workspaceName: "Assistant image test" }) });
  assert.equal(registration.status, 201, await registration.clone().text());
  const cookie = registration.headers.getSetCookie()[0].split(";")[0];
  const { currentWorkspace } = await registration.json();
  const headers = { cookie, "x-workspace-id": currentWorkspace.id, "content-type": "application/json" };
  const { csrfToken } = await (await fetch(`${apiBase}/auth/csrf`, { headers })).json();
  headers["x-csrf-token"] = csrfToken;
  const reconciliationOverview = await fetch(`${apiBase}/reconciliation/overview`, { headers });
  assert.equal(reconciliationOverview.status, 200, await reconciliationOverview.clone().text());
  assert.equal((await reconciliationOverview.json()).config.mode, "assisted");
  const capabilities = await fetch(`${apiBase}/assistant/capabilities`, { headers });
  assert.equal(capabilities.status, 200);
  const capabilityBody = await capabilities.json();
  assert.equal(capabilityBody.readOnly, true); assert.deepEqual(capabilityBody.connections, []);
  const apps = await fetch(`${apiBase}/workspaces/${currentWorkspace.id}/apps`, { headers });
  assert.equal(apps.status, 200);
  const appContext = await apps.json();
  assert.deepEqual(appContext.context.appKeys.sort(), ["crm", "erp"]);
  const preferences = await fetch(`${apiBase}/account/preferences`, { headers });
  assert.equal(preferences.status, 200);
  assert.deepEqual((await preferences.json()).preferences, { theme: null, locale: null });
  const savedPreferences = await fetch(`${apiBase}/account/preferences`, { method: "PATCH", headers, body: JSON.stringify({ theme: "dark", locale: "pt-BR" }) });
  assert.equal(savedPreferences.status, 200, await savedPreferences.clone().text());
  const revoke = await fetch(`${apiBase}/memberships/${appContext.context.membershipId}/apps`, { method: "PATCH", headers, body: JSON.stringify({ grants: { crm: false } }) });
  assert.equal(revoke.status, 200, await revoke.clone().text());
  assert.equal((await fetch(`${apiBase}/contacts`, { headers })).status, 403);
  assert.equal((await fetch(`${apiBase}/erp/customers`, { headers })).status, 200);
  const restore = await fetch(`${apiBase}/memberships/${appContext.context.membershipId}/apps`, { method: "PATCH", headers, body: JSON.stringify({ grants: { crm: true } }) });
  assert.equal(restore.status, 200, await restore.clone().text());
  assert.equal((await fetch(`${apiBase}/contacts`, { headers })).status, 200);
  const created = await fetch(`${apiBase}/assistant/conversations`, { method: "POST", headers, body: JSON.stringify({ title: "Synthetic packaged chat" }) });
  assert.equal(created.status, 200, await created.clone().text());
  const conversation = (await created.json()).conversation;
  const listed = await (await fetch(`${apiBase}/assistant/conversations`, { headers })).json();
  assert.ok(listed.conversations.some((row) => row.id === conversation.id));
  const turn = await fetch(`${apiBase}/assistant/conversations/${conversation.id}/messages`, { method: "POST", headers, body: JSON.stringify({ text: "Hello", connectionId: randomUUID(), model: "openai/gpt-oss-20b", requestId: randomUUID() }) });
  assert.equal(turn.status, 403);
  assert.ok((await turn.clone().text()).includes("assistant_connection_unavailable"));
  const connections = await fetch(`${apiBase}/account/connections`, { headers });
  assert.equal(connections.status, 200);
  assert.deepEqual((await connections.json()).connections, []);
  assert.equal((await fetch(`${apiBase}/oauth/interaction/${randomUUID()}`, { headers })).status, 404);
  console.log("Assistant images verified: reconciliation migrations and overview, packaged API assistant surface, per-app access, account preferences, ERP runtime config, MCP health/metadata/401 challenge.");
} catch (error) {
  console.error("Assistant image verification failed.");
  for (const name of [api, mcp]) { const logs = await exec("docker", ["logs", "--tail", "80", name]).catch(() => null); if (logs) console.error(logs.stdout, logs.stderr); }
  throw error;
} finally {
  for (const name of containers.reverse()) await exec("docker", ["rm", "--force", name]).catch(() => {});
  if (networkCreated) await exec("docker", ["network", "rm", network]).catch(() => {});
}
