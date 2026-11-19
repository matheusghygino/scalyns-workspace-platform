/* global AbortSignal, console, document, fetch, localStorage, process, setTimeout, URL, window */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer, request as proxyRequest } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { checkDashboardBrowser, seedDashboardRelease } from "./erp-dashboard-release-check.mjs";

// Uses published/local Linux images and disposable databases, never the local .env.
const root = fileURLToPath(new URL("../", import.meta.url));
const tag = process.env.SCALYNS_TEST_RELEASE ?? "v1.8.0";
const images = {
  api: `matheushygino/scalyns-api:${tag}`,
  erp: `matheushygino/scalyns-erp-web:${tag}`,
  platform: `matheushygino/scalyns-platform-web:${process.env.SCALYNS_TEST_PLATFORM_RELEASE ?? "v1.7.0"}`,
  crm: `matheushygino/scalyns-crm-web:${process.env.SCALYNS_TEST_CRM_RELEASE ?? "v1.6.1"}`,
};
const prefix = `scalyns-release-test-${process.pid}-${Date.now()}`;
const network = `${prefix}-net`;
const containers = [];
const targets = new Map();
const apiTargets = new Map();
let browser;
let networkCreated = false;
let checks = 0;

function docker(...args) {
  return execFileSync("docker", args, { cwd: root, encoding: "utf8", timeout: 180_000, maxBuffer: 4 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function boundPort(name, port) {
  const binding = JSON.parse(docker("inspect", "--format", "{{json .NetworkSettings.Ports}}", name));
  return Number(binding[`${port}/tcp`][0].HostPort);
}

function run(name, image, env = {}, command = [], port) {
  const fullName = `${prefix}-${name}`;
  const args = ["run", "-d", "--name", fullName, "--network", network];
  for (const [key, value] of Object.entries(env)) args.push("-e", `${key}=${value}`);
  if (port) args.push("-p", `127.0.0.1::${port}`);
  if (image === "postgres:16-alpine") args.push("--tmpfs", "/var/lib/postgresql/data");
  docker(...args, image, ...command);
  containers.push(fullName);
  if (port) {
    return { name: fullName, port: boundPort(fullName, port) };
  }
  return { name: fullName };
}

function pass(name) { checks++; console.log(`PASS ${name}`); }

async function ready(port) {
  for (let attempt = 0; attempt < 180; attempt++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2_000) })).ok) return; } catch { /* starting */ }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`Container at port ${port} did not become healthy`);
}

const proxy = createServer((req, res) => {
  const host = req.headers.host?.split(":")[0];
  const api = req.url === "/api" || req.url?.startsWith("/api/");
  const port = (api ? apiTargets : targets).get(host);
  if (!port) { res.writeHead(404).end(); return; }
  const upstream = proxyRequest({ hostname: "127.0.0.1", port, path: api ? req.url.slice(4) || "/" : req.url, method: req.method, headers: req.headers }, (incoming) => {
    res.writeHead(incoming.statusCode, incoming.headers);
    incoming.pipe(res);
  });
  upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(upstream);
});

function parseConfig(source) {
  const sandbox = { window: {} };
  runInNewContext(source, sandbox, { timeout: 1_000 });
  return JSON.parse(JSON.stringify(sandbox.window.__SCALYNS_CONFIG__));
}

async function apiRequest(port, path, { cookie = "", workspaceId = "", csrf = "", method = "GET", body, expected = 200 } = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method, signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/json", cookie, "x-workspace-id": workspaceId, "x-csrf-token": csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(payload)}`);
  return { payload, cookie: response.headers.getSetCookie()[0]?.split(";")[0], response };
}

try {
  for (const mode of ["workspace", "erp"]) {
    docker("compose", "--env-file", `deploy/scalyns-cloud/${mode}/.env.example`, "-f", `deploy/scalyns-cloud/${mode}/docker-compose.yml`, "config", "--quiet");
  }
  pass("production compose files parse using placeholder-only environment templates");

  const audit = "const fs = require('node:fs'); for (const path of ['.env', '.env.example', '.env.production.example', 'deploy', 'docs', 'codigo_recuperado.txt', 'todas_as_sessoes.json']) if (fs.existsSync('/app/' + path)) throw Error('unexpected build input: ' + path); if (require('/app/apps/api/package.json').version !== process.argv[1].slice(1)) throw Error('unexpected API version');";
  docker("run", "--rm", "--entrypoint", "node", images.api, "-e", audit, tag);
  pass("API image version and absence of environment/deployment/private export files");

  const trickyUrl = 'https://example.test/path?label="quoted"&next=\\value\nsecond-line';
  const serialized = docker("run", "--rm", "-e", `SCALYNS_PLATFORM_URL=${trickyUrl}`, "-e", "CSRF_SECRET=not-public-test-value", "--entrypoint", "sh", images.erp, "-c", "/docker-entrypoint.d/40-scalyns-runtime-config.sh && cat /usr/share/nginx/html/runtime-config.js");
  assert.deepEqual(parseConfig(serialized), { platformUrl: trickyUrl });
  assert.ok(!serialized.includes("not-public-test-value"));
  pass("public runtime config safely serializes quotes/newlines and excludes secrets");

  docker("network", "create", network);
  networkCreated = true;
  await new Promise((done) => proxy.listen(0, "127.0.0.1", done));
  const proxyPort = proxy.address().port;
  const origin = (host) => `http://${host}.release.test:${proxyPort}`;
  const workspaceDb = run("workspace-db", "postgres:16-alpine", { POSTGRES_USER: "scalyns", POSTGRES_PASSWORD: "release-test-only", POSTGRES_DB: "scalyns_workspace_platform" });
  const standaloneDb = run("standalone-db", "postgres:16-alpine", { POSTGRES_USER: "scalyns", POSTGRES_PASSWORD: "release-test-only", POSTGRES_DB: "scalyns_workspace_platform" });
  const startup = ["sh", "-c", "pnpm --filter @scalyns/db db:migrate && pnpm --filter @scalyns/db db:seed && pnpm --filter @scalyns/api start"];
  function startApi(name, database, standalone) {
    return run(name, images.api, {
      NODE_ENV: "production", API_PORT: "4000",
      DATABASE_URL: `postgresql://scalyns:release-test-only@${database.name}:5432/scalyns_workspace_platform`,
      COOKIE_SECURE: "false", COOKIE_DOMAIN: standalone ? "" : ".release.test",
      SESSION_COOKIE_NAME: standalone ? "scalyns.erp.sid" : "scalyns.sid",
      CSRF_SECRET: "release-test-csrf-secret-only", SECRETS_ENCRYPTION_KEY: "release-test-encryption-secret-only",
      INTERNAL_JOB_TOKEN: "release-test-worker-token-only", AUTH_RATE_LIMIT_MAX: "1000",
      TRUSTED_ORIGINS: standalone ? origin("standalone") : ["platform", "crm", "erp"].map(origin).join(","),
      PUBLIC_APP_URL: origin(standalone ? "standalone" : "platform"),
    }, startup, 4000);
  }
  const workspaceApi = startApi("workspace-api", workspaceDb, false);
  const standaloneApi = startApi("standalone-api", standaloneDb, true);
  await Promise.all([ready(workspaceApi.port), ready(standaloneApi.port)]);
  pass("both production API containers migrate, seed and start on fresh databases");

  const apps = [
    ["platform", images.platform, { SCALYNS_API_URL: "/api", SCALYNS_CRM_URL: origin("crm"), SCALYNS_ERP_URL: origin("erp") }],
    ["erp", images.erp, { SCALYNS_API_URL: "/api", SCALYNS_PLATFORM_URL: origin("platform") }],
    ["standalone", images.erp, { SCALYNS_API_URL: "/api", SCALYNS_PLATFORM_URL: "" }],
    ["crm", images.crm, {}],
  ];
  for (const [host, image, env] of apps) {
    const web = run(host, image, env, [], 80);
    targets.set(`${host}.release.test`, web.port);
    apiTargets.set(`${host}.release.test`, host === "standalone" ? standaloneApi.port : workspaceApi.port);
    await ready(web.port);
    assert.equal((await fetch(`http://127.0.0.1:${web.port}/?page=customers`)).status, 200);
    if (host !== "crm") {
      const configResponse = await fetch(`http://127.0.0.1:${web.port}/runtime-config.js`);
      assert.equal(configResponse.status, 200);
      assert.match(configResponse.headers.get("cache-control"), /no-store/);
      const config = parseConfig(await configResponse.text());
      assert.equal(config.apiUrl, "/api");
      if (host === "erp") assert.equal(config.platformUrl, origin("platform"));
      if (host === "standalone") assert.equal(config.platformUrl, "");
      if (host === "platform") { assert.equal(config.crmUrl, origin("crm")); assert.equal(config.erpUrl, origin("erp")); }
    }
  }
  pass("Workspace, existing CRM and the same ERP image start with mode-specific runtime URLs");

  const credentials = { email: "workspace@example.test", password: "release-test-password" };
  const owner = await apiRequest(workspaceApi.port, "/auth/register-owner", { method: "POST", expected: 201, body: { ...credentials, name: "Workspace owner", workspaceName: "Workspace Company" } });
  assert.match(owner.cookie, /^scalyns\.sid=/);
  const auth = { cookie: owner.cookie, workspaceId: owner.payload.currentWorkspace.id };
  auth.csrf = (await apiRequest(workspaceApi.port, "/auth/csrf", auth)).payload.csrfToken;
  const customer = (await apiRequest(workspaceApi.port, "/erp/customers", { ...auth, method: "POST", body: { displayName: "Persisted Customer" } })).payload.customer;
  const expense = (await apiRequest(workspaceApi.port, "/erp/expenses", { ...auth, method: "POST", body: { description: "Persisted partial payment", amount: 100 } })).payload.expense;
  await apiRequest(workspaceApi.port, `/erp/expenses/${expense.id}/pay`, { ...auth, method: "POST", body: { amount: 40, paymentMethod: "bank_transfer" } });
  await apiRequest(standaloneApi.port, "/auth/me", { cookie: owner.cookie, expected: 401 });
  pass("Workspace owner, ERP writes and rejection of a shared Workspace cookie by standalone API");

  const dashboardRequest = (path, options = {}) => apiRequest(workspaceApi.port, path, { ...auth, ...options });
  const dashboardFixture = await seedDashboardRelease({ request: dashboardRequest, sql: (statement) => docker("exec", workspaceDb.name, "psql", "-U", "scalyns", "-d", "scalyns_workspace_platform", "-v", "ON_ERROR_STOP=1", "-c", statement) });
  pass("analytical dashboard reconciles real invoice, receipt, expense, quote and stock fixtures in the production API");

  if (process.env.SCALYNS_PLAYWRIGHT_MODULE) {
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined, args: ["--host-resolver-rules=MAP *.release.test 127.0.0.1", "--no-proxy-server"] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    await context.addInitScript(() => { try { localStorage.setItem("scalyns.locale", "pt-BR"); } catch { /* about:blank has no storage */ } });
    const page = await context.newPage();
    const errors = [];
    context.on("page", (opened) => opened.on("pageerror", (error) => errors.push(error.message)));
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin("platform"));
    await page.locator('input[name="email"]').fill(credentials.email);
    await page.locator('input[name="password"]').fill(credentials.password);
    await page.locator("form").getByRole("button", { name: /Entrar|Sign in/ }).click();
    const erpLink = page.locator(`a[href^="${origin("erp")}"]`);
    await erpLink.waitFor();
    assert.equal(new URL(await erpLink.getAttribute("href")).searchParams.get("workspaceId"), auth.workspaceId);
    pass("browser: Workspace login and launcher use runtime URLs and the selected company");

    const erp = await context.newPage();
    await erp.goto(`${origin("erp")}/?workspaceId=${auth.workspaceId}`);
    await erp.locator(`a[href^="${origin("platform")}"]`).waitFor();
    assert.equal(await erp.locator('input[name="password"]').count(), 0);
    await checkDashboardBrowser({ page: erp, context, fixture: dashboardFixture, workspaceId: auth.workspaceId, request: dashboardRequest, pass });
    const crm = await context.newPage();
    await crm.goto(origin("crm"));
    await crm.locator('nav[aria-busy="false"]').first().waitFor();
    assert.equal(await crm.locator('input[name="password"]').count(), 0);
    pass(`browser: ${images.crm} and ERP accept the Workspace session without a second login`);

    const standalone = await context.newPage();
    await standalone.goto(origin("standalone"));
    await standalone.getByRole("button", { name: "Configurar primeira instalação" }).click();
    await standalone.locator('input[name="name"]').fill("Standalone owner");
    await standalone.locator('input[name="email"]').fill("standalone@example.test");
    await standalone.locator('input[name="password"]').fill(credentials.password);
    await standalone.locator('input[name="workspaceName"]').fill("Standalone Company");
    await standalone.getByRole("button", { name: "Criar proprietário e empresa" }).click();
    await standalone.getByRole("button", { name: /Sair|Sign out/, exact: true }).waitFor();
    assert.equal(await standalone.locator(`a[href^="${origin("platform")}"]`).count(), 0);
    const cookies = await context.cookies();
    assert.ok(cookies.some((cookie) => cookie.name === "scalyns.sid" && cookie.domain === ".release.test"));
    assert.ok(cookies.some((cookie) => cookie.name === "scalyns.erp.sid" && cookie.domain === "standalone.release.test"));
    pass("browser: standalone first-owner setup and host-only session coexist with the shared Workspace session");
    await standalone.setViewportSize({ width: 320, height: 740 });
    assert.ok(await standalone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await standalone.getByRole("button", { name: "Menu", exact: true }).click();
    await standalone.getByRole("button", { name: /Sair|Sign out/, exact: true }).click();
    await standalone.locator('input[name="email"]').waitFor();
    await erp.reload();
    await erp.locator(`a[href^="${origin("platform")}"]`).waitFor();
    assert.deepEqual(errors, []);
    pass("browser: standalone logout leaves Workspace session intact; mobile shell has no global overflow");
    await context.close();
  } else {
    const standalone = await apiRequest(standaloneApi.port, "/auth/register-owner", { method: "POST", expected: 201, body: { email: "standalone@example.test", password: credentials.password, name: "Standalone owner", workspaceName: "Standalone Company" } });
    assert.match(standalone.cookie, /^scalyns\.erp\.sid=/);
    assert.doesNotMatch(standalone.response.headers.get("set-cookie"), /Domain=/);
    await apiRequest(standaloneApi.port, "/auth/me", { cookie: standalone.cookie });
    pass("standalone owner setup creates a separate, host-only authenticated session");
  }
  await apiRequest(standaloneApi.port, "/auth/register-owner", { method: "POST", expected: 409, body: { email: "second@example.test", password: credentials.password, name: "Second owner", workspaceName: "Must not exist" } });
  pass("first-owner registration is disabled after initial setup");

  docker("restart", workspaceApi.name);
  // Docker can allocate a different ephemeral host port on container restart.
  workspaceApi.port = boundPort(workspaceApi.name, 4000);
  await ready(workspaceApi.port);
  assert.equal((await apiRequest(workspaceApi.port, `/erp/customers/${customer.id}`, auth)).payload.customer.displayName, "Persisted Customer");
  const persisted = (await apiRequest(workspaceApi.port, `/erp/expenses/${expense.id}`, auth)).payload.expense;
  assert.equal(persisted.amountPaid, "40.00"); assert.equal(persisted.balanceDue, "60.00");
  pass("API restart reruns migration/seed safely and preserves sessions, records and partial payments");

  for (const [mode, api] of [["workspace", workspaceApi], ["standalone", standaloneApi]]) {
    const worker = run(`${mode}-worker`, images.api, { NODE_ENV: "production", INTERNAL_API_URL: `http://${api.name}:4000`, INTERNAL_JOB_TOKEN: "release-test-worker-token-only", WORKER_POLL_INTERVAL_MS: "600000" }, ["pnpm", "--filter", "@scalyns/worker", "start"]);
    await new Promise((done) => setTimeout(done, 2_000));
    assert.equal(docker("inspect", "--format", "{{.State.Running}}", worker.name), "true");
    const output = spawnSync("docker", ["logs", worker.name], { encoding: "utf8", timeout: 15_000 });
    assert.equal(output.status, 0);
    const logs = output.stdout + output.stderr;
    assert.ok(!/scheduler failed|unauthorized|invalid_internal_job_token/i.test(logs), logs);
    assert.match(logs, /Demo cleanup scheduler completed/);
  }
  pass("background workers start from the same API image in both installations");
  console.log(`Release smoke passed: ${checks} checks (${tag}).`);
} catch (error) {
  for (const name of containers.filter((name) => name.endsWith("-api"))) {
    try { console.error(docker("logs", "--tail", "30", name)); } catch { /* preserve original failure */ }
  }
  throw error;
} finally {
  await browser?.close();
  proxy.closeAllConnections();
  if (proxy.listening) await new Promise((done) => proxy.close(done));
  for (const name of containers.reverse()) { try { docker("rm", "-f", "-v", name); } catch { /* best-effort cleanup, test containers only */ } }
  if (networkCreated) { try { docker("network", "rm", network); } catch { /* best-effort cleanup */ } }
}
