/* global AbortSignal, clearInterval, console, document, localStorage, process, setInterval, setTimeout, URL, window */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile); const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fetch = (input, options = {}) => globalThis.fetch(input, { ...options, signal: AbortSignal.timeout(5000) });
const id = randomUUID().slice(0, 8); const network = `scalyns-image-test-${id}`;
const containers = []; let networkCreated = false; let browser;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function freePort() { const socket = createServer(); await new Promise((done) => socket.listen(0, "127.0.0.1", done)); const { port } = socket.address(); await new Promise((done) => socket.close(done)); return port; }
async function image(app, name) { const { version } = JSON.parse(await readFile(resolve(root, `apps/${app}/package.json`), "utf8")); return `matheushygino/${name}:v${version}`; }
async function run(name, args) { containers.push(name); await exec("docker", ["run", "--detach", "--rm", "--name", name, "--network", network, ...args]); }
const apiImage = await image("api", "scalyns-api"); const crmImage = await image("crm-web", "scalyns-crm-web"); const portalImage = await image("platform-web", "scalyns-platform-web");
const pg = `scalyns-test-pg-${id}`; const api = `scalyns-test-api-${id}`; const worker = `scalyns-test-worker-${id}`;
const crm = `scalyns-test-crm-${id}`; const portal = `scalyns-test-portal-${id}`;
// Node 22 can unref a fetch retry socket; keep the CLI alive until bounded checks and cleanup finish.
const keepAlive = setInterval(() => {}, 1000);
try {
  for (const tag of [apiImage, crmImage, portalImage]) await exec("docker", ["image", "inspect", "--format", "{{.Id}}", tag]);
  await exec("docker", ["run", "--rm", "--network", "none", apiImage, "node", "--test", "apps/api/dist/modules/communications/quo-contact-cursor.test.js", "apps/api/dist/modules/communications/quo-client.test.js", "apps/api/dist/modules/communications/quo-sync-state.test.js"]);
  console.log("Packaged Quo cursor/client coverage passed on Linux/Node 22 with networking disabled.");
  const [apiPort, crmPort, portalPort] = await Promise.all([freePort(), freePort(), freePort()]);
  const apiBase = `http://127.0.0.1:${apiPort}`; const crmBase = `http://127.0.0.1:${crmPort}`; const portalBase = `http://127.0.0.1:${portalPort}`;
  // A dedicated bridge supports Docker Desktop loopback publishing. No production network is attached.
  // All configured credentials/data are synthetic and provider grants remain empty.
  await exec("docker", ["network", "create", network]); networkCreated = true;
  await run(pg, ["--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_USER=synthetic", "-e", "POSTGRES_PASSWORD=synthetic-image-only", "-e", "POSTGRES_DB=scalyns_image_test", "postgres:16-alpine"]);
  for (let retry = 0; ; retry++) { try { await exec("docker", ["exec", pg, "pg_isready", "-h", "127.0.0.1", "-U", "synthetic", "-d", "scalyns_image_test"]); break; } catch (error) { if (retry > 60) throw error; await sleep(250); } }
  await run(api, ["--publish", `127.0.0.1:${apiPort}:4000`, "-e", "NODE_ENV=production", "-e", "COOKIE_SECURE=false", "-e", `DATABASE_URL=postgresql://synthetic:synthetic-image-only@${pg}:5432/scalyns_image_test`, "-e", "CSRF_SECRET=synthetic-image-csrf-secret-only", "-e", "SECRETS_ENCRYPTION_KEY=synthetic-image-encryption-key-only", "-e", "INTERNAL_JOB_TOKEN=synthetic-image-worker-token", "-e", `TRUSTED_ORIGINS=${crmBase},${portalBase}`, "-e", `CRM_PUBLIC_URL=${crmBase}`, "-e", `PUBLIC_APP_URL=${crmBase}`, "-e", `WORKSPACE_PUBLIC_URL=${portalBase}`, "-e", "INTEGRATION_RUNTIME_ENABLED=true", apiImage, "sh", "-c", "pnpm --filter @scalyns/db db:migrate && pnpm --filter @scalyns/db db:seed && pnpm --filter @scalyns/api start"]);
  const apiDeadline = Date.now() + 120_000;
  for (;;) { try { const response = await fetch(`${apiBase}/health`); assert.equal(response.status, 200); break; } catch (error) { if (Date.now() > apiDeadline) throw error; await sleep(500); } }
  await run(crm, ["--publish", `127.0.0.1:${crmPort}:80`, "-e", `SCALYNS_API_URL=${apiBase}`, "-e", `SCALYNS_PLATFORM_URL=${portalBase}`, crmImage]);
  await run(portal, ["--publish", `127.0.0.1:${portalPort}:80`, "-e", `SCALYNS_API_URL=${apiBase}`, "-e", `SCALYNS_CRM_URL=${crmBase}`, "-e", `SCALYNS_PLATFORM_URL=${portalBase}`, portalImage]);
  await run(worker, ["-e", "NODE_ENV=production", "-e", `INTERNAL_API_URL=http://${api}:4000`, "-e", "INTERNAL_JOB_TOKEN=synthetic-image-worker-token", "-e", "WORKER_POLL_INTERVAL_MS=2000", "-e", "INTEGRATION_POLL_INTERVAL_MS=500", apiImage, "pnpm", "--filter", "@scalyns/worker", "start"]);
  for (const base of [crmBase, portalBase]) for (let retry = 0; ; retry++) { try { assert.equal((await fetch(`${base}/health`)).status, 200); break; } catch (error) { if (retry > 30) throw error; await sleep(250); } }
  for (const base of [crmBase, portalBase]) { const config = await (await fetch(`${base}/runtime-config.js`)).text(); assert.ok(config.includes(apiBase)); assert.ok(!config.includes("synthetic-image-worker-token")); }
  const registration = await fetch(`${apiBase}/auth/register-owner`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Synthetic image owner", email: "image-owner@example.test", password: "synthetic-image-password", workspaceName: "Image smoke test" }) });
  assert.equal(registration.status, 201, await registration.clone().text());
  const cookie = registration.headers.getSetCookie()[0].split(";")[0]; const { currentWorkspace } = await registration.json();
  const headers = { cookie, "x-workspace-id": currentWorkspace.id, "content-type": "application/json" };
  const { csrfToken } = await (await fetch(`${apiBase}/auth/csrf`, { headers })).json(); headers["x-csrf-token"] = csrfToken;
  const hub = await (await fetch(`${apiBase}/integrations`, { headers })).json(); assert.equal(hub.runtime.enabled, true);
  assert.ok(hub.providers.some((provider) => provider.key === "openai" && provider.availability === "available"));
  const aiSaved = await fetch(`${apiBase}/integrations/connections`, { method: "POST", headers, body: JSON.stringify({ providerKey: "openai", label: "Synthetic OpenAI", credentials: { apiKey: "sk-synthetic-image-not-a-real-key" }, capabilities: [] }) }); assert.equal(aiSaved.status, 200); assert.ok(!(await aiSaved.text()).includes("sk-synthetic-image-not-a-real-key"));
  const aiSettings = await fetch(`${apiBase}/ai/settings`, { headers }); assert.equal(aiSettings.status, 200); const ai = await aiSettings.json(); assert.equal(ai.runtimeEnabled, true); assert.deepEqual(ai.rules, []); assert.ok(ai.models.some((model) => model.id === "gpt-5.4-mini-2026-03-17")); assert.equal(ai.connections.find((connection) => connection.provider === "openai").verified, false);
  const workflowOptions = await fetch(`${apiBase}/automations/options`, { headers }); assert.equal(workflowOptions.status, 200); assert.ok((await workflowOptions.json()).pipelines.length >= 1);
  const workflowDraft = await fetch(`${apiBase}/automations`, { method: "POST", headers, body: JSON.stringify({ name: "Synthetic workflow draft", status: "draft", definition: { version: 2, trigger: { type: "manual" }, steps: [{ id: "step-1", type: "create_note", config: { body: "Synthetic workflow" } }] } }) }); assert.equal(workflowDraft.status, 200, await workflowDraft.clone().text()); const workflowBody = await (await fetch(`${apiBase}/automations`, { headers })).json(); assert.ok(workflowBody.automations.some((flow) => flow.name === "Synthetic workflow draft" && flow.definition?.steps?.length === 1));
  const saved = await fetch(`${apiBase}/integrations/connections`, { method: "POST", headers, body: JSON.stringify({ providerKey: "quo", label: "Synthetic Quo", credentials: { apiKey: "synthetic-image-not-a-real-api-key" }, capabilities: [] }) }); assert.equal(saved.status, 200);
  const quoConnection = await saved.json(); assert.ok(!JSON.stringify(quoConnection).includes("synthetic-image-not-a-real-api-key"));
  const quoRuntime = await (await fetch(`${apiBase}/integrations/connections/${quoConnection.connection.id}/runtime`, { headers })).json();
  assert.equal(quoRuntime.executorAvailable, true); assert.deepEqual(quoRuntime.jobs, []);
  // Exercise the packaged Inbox/name resolver and diagnostic history with synthetic records.
  // Read-only grants ensure the worker cannot make any external Quo request.
  const grant = await fetch(`${apiBase}/integrations/connections/${quoConnection.connection.id}/grants/crm`, { method: "PATCH", headers, body: JSON.stringify({ expectedVersion: quoConnection.connection.version, enabled: true, capabilities: ["communications.read"] }) }); assert.equal(grant.status, 200);
  const channelId = randomUUID(); const conversationId = randomUUID(); const correlationId = randomUUID();
  const diagnostic = { provider: "quo", endpoint: "/v1/contacts", method: "GET", code: "quo_request_failed", upstreamStatus: 400, providerCode: "0801400", providerMessage: "Synthetic validation failure", correlationId, retryable: false };
  await exec("docker", ["exec", pg, "psql", "-U", "synthetic", "-d", "scalyns_image_test", "-v", "ON_ERROR_STOP=1", "-c", `
    insert into communication_channels(id,workspace_id,connector_config_id,provider,type,label,external_id,address) values('${channelId}','${currentWorkspace.id}','${quoConnection.connection.id}','quo','phone','Synthetic Quo number','PNsynthetic','+15005550006');
    insert into communication_conversations(id,workspace_id,connector_config_id,channel_id,provider,external_id,title,participants) values('${conversationId}','${currentWorkspace.id}','${quoConnection.connection.id}','${channelId}','quo','CNsynthetic','+15005550007','[{"phone":"+15005550007"}]');
    insert into communication_identities(workspace_id,connector_config_id,provider,external_id,phone,display_name,raw_payload) values('${currentWorkspace.id}','${quoConnection.connection.id}','quo','synthetic-contact','+15005550007','Amelia Ng','{"id":"synthetic-contact","defaultFields":{"firstName":"Amelia","lastName":"Ng","phoneNumbers":[{"name":"mobile","value":"+15005550007"}]}}');
    insert into integration_jobs(workspace_id,connector_config_id,kind,state,request_key,trigger,connection_version,correlation_id,result) values('${currentWorkspace.id}','${quoConnection.connection.id}','quo.sync','dead','synthetic-image-diagnostic','manual',1,'${correlationId}','${JSON.stringify({ fetchedCounts: { identities: 1 }, diagnostics: [diagnostic] })}');
    insert into acquisition_leads(workspace_id,connector_config_id,source,source_entity,source_id,arrived_at,status,contact_name,contact_phone) values('${currentWorkspace.id}','${quoConnection.connection.id}','google_local_services','local_services_lead','gls-synthetic',now()-interval '1 day','arrived','Synthetic GLS lead','+15005558888');
    select count(*) from ai_action_applications;
  `]);
  const acquisitionSummary = await (await fetch(`${apiBase}/acquisition/summary`, { headers })).json();
  assert.equal(acquisitionSummary.sources.find((row) => row.source === "google_local_services").arrived, 1);
  const acquisitionLeads = await (await fetch(`${apiBase}/acquisition/leads?status=unmatched`, { headers })).json();
  assert.equal(acquisitionLeads.leads.length, 1); assert.equal(acquisitionLeads.leads[0].source, "google_local_services");
  const inbox = await (await fetch(`${apiBase}/communications/conversations?q=Amelia`, { headers })).json(); assert.equal(inbox.conversations[0].title, "Amelia Ng"); assert.equal(inbox.conversations[0].contact, null);
  const thread = await (await fetch(`${apiBase}/communications/conversations/${conversationId}`, { headers })).json(); assert.equal(thread.conversation.title, "Amelia Ng"); assert.equal(thread.conversation.participants[0].name, "Amelia Ng");
  const diagnosed = await (await fetch(`${apiBase}/integrations/connections/${quoConnection.connection.id}/runtime`, { headers })).json(); assert.equal(diagnosed.jobs[0].result.diagnostics[0].providerCode, "0801400"); assert.equal(diagnosed.jobs[0].result.diagnostics[0].correlationId, correlationId);
  const seedNewActivity = async () => {
    await exec("docker", ["exec", pg, "psql", "-U", "synthetic", "-d", "scalyns_image_test", "-v", "ON_ERROR_STOP=1", "-c", `update communication_conversations set title='Morning customer',participants='[{"phone":"+15005559999","name":"Morning customer"}]',raw_payload='{"name":"Morning customer"}',last_activity_at=now() where workspace_id='${currentWorkspace.id}' and external_id='CNimageOld120';`]);
  };
  if (process.argv.includes("--quo-inbox")) {
    const observed = new Date(Date.now() - 60_000).toISOString();
    const freshness = { latestActivityAt: observed, checkedThrough: observed, recentPending: false, historyPending: false, contactsPending: false, numbers: [{ phoneNumberId: "PNsynthetic", label: "Synthetic Quo number", latestActivityAt: observed, checkedThrough: observed, recentPending: false, historyPending: false, pendingThreads: 0 }] };
    await exec("docker", ["exec", pg, "psql", "-U", "synthetic", "-d", "scalyns_image_test", "-v", "ON_ERROR_STOP=1", "-c", `
      update communication_conversations set last_activity_at='${observed}' where id='${conversationId}';
      insert into communication_conversations(workspace_id,connector_config_id,channel_id,provider,external_id,title,participants,last_activity_at) select '${currentWorkspace.id}','${quoConnection.connection.id}','${channelId}','quo','CNimageOld'||n,'Older customer '||n,jsonb_build_array(jsonb_build_object('name','Older customer '||n,'phone','+15005559999')),null from generate_series(1,120) as n;
      update connector_configs set last_sync_at=now(),config=jsonb_set(config,'{quo}',coalesce(config->'quo','{}'::jsonb)||'${JSON.stringify({ lastSyncSummary: { freshness, hasMore: false, incomplete: false, syncedAt: observed } })}'::jsonb) where id='${quoConnection.connection.id}';
    `]);
  }
  const jobber = await fetch(`${apiBase}/integrations/connections`, { method: "POST", headers, body: JSON.stringify({ providerKey: "jobber", label: "Synthetic Jobber", credentials: {}, capabilities: [] }) }); assert.equal(jobber.status, 200);
  const { connection } = await jobber.json(); const history = await fetch(`${apiBase}/integrations/connections/${connection.id}/runtime`, { headers }); assert.equal(history.status, 200); assert.deepEqual((await history.json()).jobs, []);
  assert.equal((await fetch(`${apiBase}/internal/jobs/integration-queue`, { method: "POST" })).status, 401);
  const drained = await fetch(`${apiBase}/internal/jobs/integration-queue`, { method: "POST", headers: { authorization: "Bearer synthetic-image-worker-token" } }); assert.equal(drained.status, 200); assert.equal((await drained.json()).processed, 0);
  if (process.argv.includes("--quo-inbox")) {
    const { checkQuoInboxBrowser } = await import("./quo-inbox-browser-checks.mjs");
    await checkQuoInboxBrowser({ crmBase, apiBase, cookie, workspaceId: currentWorkspace.id, seedNewActivity });
  } else if (process.argv.includes("--jobber-ops")) {
    const { checkJobberOpsBrowsers } = await import("./jobber-ops-browser-checks.mjs");
    await checkJobberOpsBrowsers({ crmBase, apiBase, cookie, workspaceId: currentWorkspace.id });
  } else if (process.argv.includes("--email-campaigns")) {
    const { checkEmailCampaignMenus } = await import("./email-campaigns-browser-checks.mjs");
    await checkEmailCampaignMenus({ crmBase, apiBase, cookie, workspaceId: currentWorkspace.id });
  } else if (process.env.SCALYNS_PLAYWRIGHT_MODULE) {
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href); browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    const context = await browser.newContext({ locale: "pt-BR" }); const cookieAt = cookie.indexOf("=");
    await context.addCookies([{ name: cookie.slice(0, cookieAt), value: cookie.slice(cookieAt + 1), url: apiBase, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage(); const errors = []; page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("scalyns.locale", "pt-BR"));
    await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.goto(`${crmBase}/?page=inbox&workspaceId=${currentWorkspace.id}`); await page.getByRole("heading", { name: "Amelia Ng", exact: true }).waitFor();
    await page.goto(`${crmBase}/?page=acquisition&workspaceId=${currentWorkspace.id}`); await page.getByRole("heading", { name: "Leads que chegaram vs fecharam por fonte", exact: true }).waitFor(); await page.getByText("Google Local Services", { exact: true }).first().waitFor();
    await page.goto(`${crmBase}/?page=dashboard&workspaceId=${currentWorkspace.id}`); await page.getByRole("heading", { name: "Painéis", exact: true }).waitFor();
    assert.equal(await page.getByTestId("dashboard-widget-active_customers").getAttribute("data-status"), "ready");
    assert.equal(await page.getByTestId("dashboard-widget-completed_services").getAttribute("data-status"), "ready");
    await page.getByRole("button", { name: "Conferir contagem de leads", exact: true }).click();
    const acquisitionAudit = page.getByRole("dialog", { name: "Conciliação da contagem de leads", exact: true });
    await acquisitionAudit.getByRole("columnheader", { name: "Chegadas importadas da fonte", exact: true }).waitFor();
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Acquisition audit overflow at ${width}px`);
    }
    const csv = page.waitForEvent("download"); await acquisitionAudit.getByRole("button", { name: "Exportar conciliação CSV", exact: true }).click();
    assert.ok((await csv).suggestedFilename().endsWith(".csv"));
    await acquisitionAudit.getByRole("button", { name: "Fechar", exact: true }).first().click();
    await page.goto(`${crmBase}/?page=connectors&workspaceId=${currentWorkspace.id}`);
    await page.getByRole("heading", { name: "Integrações", exact: true }).waitFor();
    await page.locator("button").filter({ hasText: "OpenAI" }).first().waitFor();
    await page.getByRole("button", { name: "Conexões compartilhadas e permissões de aplicativos", exact: true }).click();
    const card = page.getByRole("heading", { name: "Jobber", exact: true }).locator("xpath=ancestor::section[1]"); await card.getByRole("button", { name: "Gerenciar", exact: true }).click();
    await page.getByRole("dialog", { name: "Jobber", exact: true }).getByRole("tab", { name: "Sincronizações", exact: true }).click();
    await page.getByText("Nenhuma execução persistente registrada", { exact: false }).waitFor();
    await page.goto(`${crmBase}/?page=automations&workspaceId=${currentWorkspace.id}`);
    await page.getByRole("heading", { name: "Workflows", exact: true }).first().waitFor();
    await page.getByRole("button", { name: /Novo workflow/ }).first().click();
    await page.getByRole("button", { name: /Adicionar passo/ }).first().click();
    await page.getByRole("button", { name: "Canvas visual", exact: true }).click();
    await page.getByText("Arraste os nós para organizar. Clique em um passo para editá-lo abaixo.", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Voltar/ }).first().click();
    assert.equal(await page.getByRole("button", { name: "Testar LLM agora", exact: true }).count(), 0);
    await page.goto(`${crmBase}/?page=ai&aiTab=settings&workspaceId=${currentWorkspace.id}`);
    await page.getByRole("heading", { name: "IA de comunicação", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Planejar atividades e solicitações", exact: true }).waitFor();
    await page.getByRole("button", { name: "Personalizar modelo", exact: true }).first().click();
    const recipe = page.getByRole("dialog", { name: "Personalizar receita de IA", exact: true });
    assert.equal(await recipe.getByRole("checkbox", { name: "Habilitar esta receita", exact: true }).isChecked(), false);
    assert.equal(await recipe.getByRole("button", { name: "Salvar receita de IA", exact: true }).isDisabled(), true);
    await page.keyboard.press("Escape");
    await page.goto(`${portalBase}/?page=integrations&workspaceId=${currentWorkspace.id}`); await page.getByRole("heading", { name: "Central de integrações", exact: true }).waitFor(); assert.deepEqual(errors, []);
  } else console.log("Image browser coverage skipped: provide SCALYNS_PLAYWRIGHT_MODULE for it.");
  await sleep(1000); const state = (await exec("docker", ["inspect", "--format", "{{.State.Running}}", worker])).stdout.trim(); assert.equal(state, "true");
  console.log("Images verified: migrations/seeds through communication AI, API, session/CSRF, encryption, Hub/runtime, OpenAI settings/visual recipe, nginx runtime URLs, CRM/Workspace UI and worker. Dedicated disposable network; no real provider credentials or inference used.");
} catch (error) {
  console.error("Integration image verification failed.");
  for (const name of [api, worker]) { const result = await exec("docker", ["logs", "--tail", "60", name]).catch(() => null); if (result) console.error(result.stdout, result.stderr); }
  throw error;
} finally {
  await browser?.close(); for (const name of containers.reverse()) await exec("docker", ["rm", "--force", name]).catch(() => {});
  if (networkCreated) await exec("docker", ["network", "rm", network]).catch(() => {});
  clearInterval(keepAlive);
}

