/* global Buffer, console, document, localStorage, process, setTimeout, URL, window */
import assert from "node:assert/strict";
import { createServer, request as proxyRequest } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Built frontends + real local API/disposable PostgreSQL. All outside-browser requests are blocked. */
export async function checkIntegrationBrowsers({ apiBase, client }) {
  assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE, "SCALYNS_PLAYWRIGHT_MODULE must identify an installed Playwright module");
  const servers = [];
  let browser;
  const serve = (app) => serveIntegrationBuild(app, apiBase, servers);
  try {
    const platform = await serve("platform-web"); const crm = await serve("crm-web");
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    const cookieAt = client.cookie.indexOf("=");
    for (const [locale, theme] of [["pt-BR", "light"], ["en", "dark"]]) {
      const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage(); const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await context.addCookies([{ name: client.cookie.slice(0, cookieAt), value: client.cookie.slice(cookieAt + 1), url: platform, httpOnly: true, sameSite: "Lax" }]);
      await page.addInitScript(({ locale, theme }) => { localStorage.setItem("scalyns.locale", locale); localStorage.setItem("scalyns.theme", theme); }, { locale, theme });
      await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
      await page.goto(`${platform}/?page=integrations&workspaceId=${client.workspaceId}`);
      const label = (en, pt) => locale === "pt-BR" ? pt : en;
      await page.getByRole("heading", { name: label("Integration Hub", "Central de integrações"), exact: true }).waitFor();
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      assert.equal(await page.locator("html").getAttribute("lang"), locale);
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Hub document overflow at ${width}px`);
      }
      const quoCard = page.getByRole("heading", { name: "Quo", exact: true }).locator("xpath=ancestor::section[1]");
      await quoCard.getByRole("button", { name: label("Manage", "Gerenciar"), exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Quo", exact: true }); await dialog.waitFor();
      assert.equal(await dialog.getByLabel("API Key").inputValue(), "");
      assert.ok(!((await dialog.textContent()) || "").includes("synthetic-reconnected-key"));
      const connectionTab = dialog.getByRole("tab", { name: label("Connection", "Conexão"), exact: true });
      await connectionTab.focus(); await page.keyboard.press("ArrowRight");
      assert.equal(await dialog.getByRole("tab", { name: label("Apps & permissions", "Apps e permissões"), exact: true }).getAttribute("aria-selected"), "true");
      const readCapability = dialog.getByRole("checkbox", { name: /communications.read/ }); await readCapability.check();
      await dialog.getByRole("button", { name: label("Save app permissions", "Salvar permissões do aplicativo"), exact: true }).click();
      await page.getByText(label("Application permissions updated.", "Permissões do aplicativo atualizadas."), { exact: true }).waitFor();
      await dialog.getByRole("tab", { name: label("Connection", "Conexão"), exact: true }).click();
      await dialog.getByRole("button", { name: label("Test credentials (read-only)", "Testar credenciais (somente leitura)"), exact: true }).click();
      await page.getByText(label("Credentials tested. No synchronization or message was sent.", "Credenciais testadas. Nenhuma sincronização ou mensagem foi enviada."), { exact: true }).waitFor();
      await dialog.getByRole("button", { name: label("Pause", "Pausar"), exact: true }).click();
      await dialog.getByRole("button", { name: label("Resume", "Retomar"), exact: true }).waitFor();
      await dialog.getByRole("button", { name: label("Resume", "Retomar"), exact: true }).click();
      await dialog.getByRole("button", { name: label("Pause", "Pausar"), exact: true }).waitFor();
      await page.keyboard.press("Escape"); assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(await quoCard.getByRole("button", { name: label("Manage", "Gerenciar"), exact: true }).evaluate((element) => element === document.activeElement), true);
      await page.getByLabel(label("Search providers", "Buscar provedores"), { exact: true }).fill("provider-does-not-exist");
      await page.getByRole("heading", { name: label("No integrations match these filters", "Nenhuma integração corresponde aos filtros"), exact: true }).waitFor();
      await page.getByLabel(label("Search providers", "Buscar provedores"), { exact: true }).fill("");
      // Simulated request failure is a browser contract test, not a provider outage test.
      await page.route("**/api/integrations", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"synthetic_unavailable"}' }));
      await page.getByRole("button", { name: label("Refresh", "Atualizar"), exact: true }).click();
      await page.getByRole("alert").waitFor(); await page.unroute("**/api/integrations");
      await page.goto(`${crm}/?page=connectors&workspaceId=${client.workspaceId}`);
      await page.getByRole("heading", { name: label("Integrations", "Integrações"), exact: true }).waitFor();
      const openAiCard = page.locator("button").filter({ hasText: "OpenAI" }).first();
      await openAiCard.waitFor();
      await openAiCard.click();
      await page.getByRole("heading", { name: "OpenAI", exact: true }).waitFor();
      await page.getByRole("button", { name: label("Setup", "Configuração"), exact: true }).click();
      await page.getByRole("button", { name: label("Open Integration Hub", "Abrir Central de integrações"), exact: true }).click();
      await page.getByRole("heading", { name: label("Integration Hub", "Central de integrações"), exact: true }).waitFor();
      await page.getByRole("heading", { name: "OpenAI", exact: true }).waitFor();
      await page.getByRole("button", { name: label("Back to CRM integrations", "Voltar às integrações do CRM"), exact: true }).click();
      await page.getByRole("heading", { name: label("Integrations", "Integrações"), exact: true }).waitFor();
      await page.getByRole("button", { name: label("Shared connections and app permissions", "Conexões compartilhadas e permissões de aplicativos"), exact: true }).click();
      await page.getByRole("heading", { name: label("Integration Hub", "Central de integrações"), exact: true }).waitFor();
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`Integration browsers: ${locale}, ${theme}, 320/768/1440px, keyboard/focus, grants, read-only test, pause/resume, errors, CRM shared view passed.`);
    }
  } finally { await browser?.close(); for (const server of servers) await new Promise((done) => server.close(done)); }
}

async function serveIntegrationBuild(app, apiBase, servers) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const base = resolve(root, `apps/${app}/dist`);
  const server = createServer(async (req, res) => {
    if (req.url.startsWith("/api/")) {
      const target = new URL(apiBase);
      const outgoing = proxyRequest({ hostname: target.hostname, port: target.port, path: req.url.slice(4), method: req.method, headers: req.headers }, (incoming) => { res.writeHead(incoming.statusCode, incoming.headers); incoming.pipe(res); });
      outgoing.on("error", () => { res.writeHead(502); res.end(); }); req.pipe(outgoing); return;
    }
    if (req.url === "/runtime-config.js") { res.writeHead(200, { "content-type": "application/javascript" }); res.end('window.__SCALYNS_CONFIG__={apiUrl:"/api",crmUrl:"",platformUrl:"",erpUrl:""};'); return; }
    try {
      let file = resolve(base, `.${decodeURIComponent(new URL(req.url, "http://local.test").pathname)}`);
      if (file !== base && !file.startsWith(base + sep)) { res.writeHead(403); res.end(); return; }
      try { if ((await stat(file)).isDirectory()) file = resolve(file, "index.html"); }
      catch { file = resolve(base, "index.html"); }
      const types = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }); res.end(await readFile(file));
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done)); servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

export async function checkIntegrationRuntimeBrowsers({ apiBase, client, drain, forceFailure }) {
  const servers = []; let browser;
  try {
    assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE);
    const origin = await serveIntegrationBuild("crm-web", apiBase, servers);
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    const context = await browser.newContext({ locale: "pt-BR", viewport: { width: 1440, height: 1000 } });
    const cookieAt = client.cookie.indexOf("=");
    await context.addCookies([{ name: client.cookie.slice(0, cookieAt), value: client.cookie.slice(cookieAt + 1), url: origin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage(); const errors = []; page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("scalyns.locale", "pt-BR"));
    await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.goto(`${origin}/?page=connectors&workspaceId=${client.workspaceId}&integration=jobber`);
    await page.getByRole("button", { name: "Conexão compartilhada e histórico de execução", exact: true }).click();
    const card = page.getByRole("heading", { name: "Jobber", exact: true }).locator("xpath=ancestor::section[1]");
    await card.getByRole("button", { name: "Gerenciar", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Jobber", exact: true });
    await dialog.getByRole("tab", { name: "Sincronizações", exact: true }).click();
    await dialog.getByRole("button", { name: "Enfileirar sincronização", exact: true }).click();
    await dialog.getByText("Na fila", { exact: true }).first().waitFor();
    await drain();
    await dialog.getByRole("button", { name: "Atualizar histórico", exact: true }).click();
    await dialog.getByText("Concluída", { exact: true }).first().waitFor();
    await dialog.getByRole("button", { name: "Enfileirar sincronização", exact: true }).click();
    await dialog.getByText("Na fila", { exact: true }).first().waitFor();
    await forceFailure();
    await dialog.getByRole("button", { name: "Atualizar histórico", exact: true }).click();
    await dialog.getByRole("button", { name: "Tentar novamente o job", exact: true }).click();
    await dialog.getByText("Na fila", { exact: true }).first().waitFor();
    await drain(); await dialog.getByRole("button", { name: "Atualizar histórico", exact: true }).click();
    await dialog.getByText("Concluída", { exact: true }).first().waitFor();
    for (const width of [320, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Runtime overflow at ${width}px`); }
    await page.keyboard.press("Escape"); assert.equal(await page.getByRole("dialog").count(), 0); assert.deepEqual(errors, []);
    console.log("Runtime browser: real queued/completed/dead/retry states, CRM standalone and 320/768/1440px passed.");
  } finally { await browser?.close(); for (const server of servers) await new Promise((done) => server.close(done)); }
}

export async function checkWorkflowBrowsers({ apiBase, client, verify }) {
  const servers = []; let browser;
  try {
    assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE);
    const origin = await serveIntegrationBuild("crm-web", apiBase, servers);
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    for (const [locale, theme] of [["pt-BR", "light"], ["en", "dark"]]) {
      const label = (en, pt) => locale === "pt-BR" ? pt : en;
      const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } });
      const cookieAt = client.cookie.indexOf("=");
      await context.addCookies([{ name: client.cookie.slice(0, cookieAt), value: client.cookie.slice(cookieAt + 1), url: origin, httpOnly: true, sameSite: "Lax" }]);
      const page = await context.newPage(); const errors = []; page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(({ locale, theme }) => { localStorage.setItem("scalyns.locale", locale); localStorage.setItem("scalyns.theme", theme); }, { locale, theme });
      await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
      await page.goto(`${origin}/?page=automations&workspaceId=${client.workspaceId}`);
      await page.getByRole("heading", { name: label("Workflows", "Workflows"), exact: true }).first().waitFor();
      await page.getByRole("button", { name: new RegExp(label("New workflow", "Novo workflow")) }).first().click();
      const name = `Browser workflow ${locale}`;
      await page.getByLabel(new RegExp(label("Workflow name", "Nome do workflow"))).fill(name);
      await page.getByRole("button", { name: new RegExp(label("Add step", "Adicionar passo")) }).first().click();
      await page.getByLabel(label("Title", "Título"), { exact: true }).fill(`Task from ${locale}`);
      await page.getByRole("button", { name: label("Visual canvas", "Canvas visual"), exact: true }).click();
      await page.getByText(label("Drag nodes to organize. Click a step to edit it below.", "Arraste os nós para organizar. Clique em um passo para editá-lo abaixo."), { exact: true }).waitFor();
      assert.ok((await page.getByText(label("Trigger", "Gatilho"), { exact: true }).count()) >= 1);
      await page.getByRole("button", { name: label("Guided builder", "Construtor guiado"), exact: true }).click();
      await page.getByRole("button", { name: label("Save draft", "Salvar rascunho"), exact: true }).click();
      await page.getByText(label("Workflow saved.", "Workflow salvo."), { exact: true }).waitFor();
      await page.getByText(name, { exact: true }).waitFor();
      await page.getByText(name, { exact: true }).click();
      await page.getByLabel(label("Step type", "Tipo de passo")).first().selectOption("wait");
      await page.getByRole("button", { name: /Add step|Adicionar passo/ }).first().click();
      await page.getByText(label("Wait (minutes)", "Esperar (minutos)"), { exact: true }).waitFor();
      await page.getByLabel(label("Step type", "Tipo de passo")).first().selectOption("branch");
      await page.getByRole("button", { name: /Add step|Adicionar passo/ }).first().click();
      await page.getByText(label("Branch condition", "Condição da ramificação"), { exact: true }).waitFor();
      await page.getByRole("button", { name: label("Save draft", "Salvar rascunho"), exact: true }).click();
      await page.getByText(label("Workflow saved.", "Workflow salvo."), { exact: true }).waitFor();
      await page.getByText(name, { exact: true }).click();
      await page.getByRole("button", { name: label("Simulate", "Simular"), exact: true }).click();
      const simulation = page.getByRole("dialog", { name: label("Simulate workflow", "Simular workflow"), exact: true }); await simulation.waitFor();
      await simulation.getByLabel(label("Find a lead", "Buscar lead")).fill("Synthetic workflow lead");
      await simulation.getByRole("option", { name: "Synthetic workflow lead" }).waitFor({ state: "attached" });
      await simulation.locator("select").selectOption(client.leadId);
      await simulation.getByRole("button", { name: label("Run simulation", "Executar simulação"), exact: true }).click();
      await simulation.getByText(label("would run", "executaria"), { exact: true }).first().waitFor();
      await page.keyboard.press("Escape");
      for (const width of [320, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Workflow overflow at ${width}px`); }
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      assert.deepEqual(errors, []);
      await context.close();
      await verify(name);
    }
  } finally { await browser?.close(); for (const server of servers) await new Promise((done) => server.close(done)); }
}

export async function checkAiBrowsers({ apiBase, client, drain, verify }) {
  const servers = []; let browser;
  try {
    assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE);
    const origin = await serveIntegrationBuild("crm-web", apiBase, servers);
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    for (const [locale, theme] of [["pt-BR", "light"], ["en", "dark"]]) {
      const label = (en, pt) => locale === "pt-BR" ? pt : en;
      const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } });
      const cookieAt = client.cookie.indexOf("=");
      await context.addCookies([{ name: client.cookie.slice(0, cookieAt), value: client.cookie.slice(cookieAt + 1), url: origin, httpOnly: true, sameSite: "Lax" }]);
      const page = await context.newPage(); const errors = []; page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(({ locale, theme }) => { localStorage.setItem("scalyns.locale", locale); localStorage.setItem("scalyns.theme", theme); }, { locale, theme });
      await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
      const monitoringResponse = page.waitForResponse((response) => response.url().includes("/api/ai/monitoring"));
      await page.goto(`${origin}/?page=ai&aiTab=settings&workspaceId=${client.workspaceId}`);
      assert.equal((await monitoringResponse).status(), 200);
      await page.getByRole("heading", { name: label("AI connections and direct test", "Conexões de IA e teste direto") }).waitFor();
      await page.getByRole("heading", { name: /Communication AI|IA de comunicação/ }).waitFor();
      await page.getByRole("button", { name: label("Test LLM now", "Testar LLM agora") }).first().click();
      await page.getByText("SCALYNS_OK").waitFor();
      for (const width of [320, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `AI settings overflow at ${width}px`); }
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme); assert.equal(await page.locator("html").getAttribute("lang"), locale);
      await page.getByRole("button", { name: label("Customize recipe", "Personalizar modelo"), exact: true }).first().click();
      const editor = page.getByRole("dialog", { name: label("Customize AI recipe", "Personalizar receita de IA"), exact: true });
      const recipeName = `Synthetic visual review ${locale}`;
      await editor.getByLabel(label("Recipe name", "Nome da receita"), { exact: true }).fill(recipeName);
      const enabled = editor.getByRole("checkbox", { name: label("Enable this recipe", "Habilitar esta receita"), exact: true }); assert.equal(await enabled.isChecked(), false);
      await editor.getByRole("checkbox", { name: /Synthetic channel/ }).check();
      await editor.getByText(label("Daily run time", "Horário da execução diária"), { exact: true }).waitFor();
      await editor.getByLabel(label("Execution mode", "Modo de execução")).selectOption("review");
      await editor.getByRole("checkbox", { name: /Synthetic need/ }).check();
      await editor.getByRole("button", { name: label("Add permitted transition", "Adicionar transição permitida"), exact: true }).click();
      await enabled.check();
      const save = page.waitForResponse((response) => response.url().endsWith("/api/ai/rules") && response.request().method() === "POST");
      await editor.getByRole("button", { name: label("Save AI recipe", "Salvar receita de IA"), exact: true }).click(); assert.equal((await save).status(), 200);
      await editor.waitFor({ state: "hidden" }); const savedRuleHeading = page.getByRole("heading", { name: recipeName, exact: true }); await savedRuleHeading.waitFor();
      const savedRuleCard = savedRuleHeading.locator("xpath=../..");
      await savedRuleCard.getByRole("button", { name: label("Run scan now", "Executar varredura agora"), exact: true }).click();
      const scanDialog = page.getByRole("dialog", { name: label("Run scan now", "Executar varredura agora"), exact: true }); await scanDialog.waitFor();
      await scanDialog.getByText(label("queued immediately after you confirm", "enfileirada imediatamente após a confirmação")).waitFor();
      await scanDialog.getByLabel(label("From", "De"), { exact: true }).waitFor(); await scanDialog.getByLabel(label("To", "Até"), { exact: true }).waitFor();
      await scanDialog.getByRole("button", { name: label("Cancel", "Cancelar"), exact: true }).click(); await scanDialog.waitFor({ state: "detached" });
      await page.goto(`${origin}/?page=inbox&conversationId=${client.conversationId}&workspaceId=${client.workspaceId}`);
      await page.getByRole("button", { name: label("AI / linked lead", "IA / lead vinculado"), exact: true }).click();
      const dialog = page.getByRole("dialog", { name: label("Conversation AI and CRM lead", "IA da conversa e lead do CRM"), exact: true });
      await dialog.getByLabel(label("Search accessible leads", "Buscar leads acessíveis")).fill("Synthetic AI");
      await dialog.getByRole("option", { name: "Synthetic AI lead", exact: true }).waitFor({ state: "attached" });
      await dialog.getByLabel(label("Lead for this conversation", "Lead desta conversa")).selectOption(client.leadId);
      const linked = page.waitForResponse((response) => response.url().endsWith(`/api/communications/conversations/${client.conversationId}/lead`) && response.request().method() === "PATCH");
      await dialog.getByRole("button", { name: label("Link and confirm conversation", "Vincular e confirmar conversa"), exact: true }).click(); assert.equal((await linked).status(), 200);
      await dialog.getByLabel(label("Analysis recipe", "Receita de análise")).selectOption({ label: recipeName });
      const selectedRuleId = await dialog.getByLabel(label("Analysis recipe", "Receita de análise")).inputValue();
      const queued = page.waitForResponse((response) => response.url().endsWith("/api/ai/analyses") && response.request().method() === "POST");
      await dialog.getByRole("button", { name: label("Analyze selected conversation", "Analisar conversa selecionada"), exact: true }).click(); const acknowledged = await queued; assert.equal(acknowledged.status(), 200); assert.equal(acknowledged.request().postDataJSON().ruleId, selectedRuleId);
      let latest;
      for (let attempt = 0; attempt < 6; attempt++) {
        await drain();
        const snapshotResponse = await page.request.get(`${origin}/api/ai/leads/${client.leadId}`, { headers: { "x-workspace-id": client.workspaceId } });
        const snapshot = await snapshotResponse.json();
        latest = snapshot.analyses?.find((analysis) => analysis.ruleId === selectedRuleId);
        if (latest?.state !== "pending") break;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      await dialog.getByRole("button", { name: label("Refresh analyses", "Atualizar análises"), exact: true }).click();
      assert.equal(latest?.state, "ready", `AI browser state: ${JSON.stringify(latest && { state: latest.state, jobState: latest.jobState, errorCode: latest.errorCode, blockedBy: latest.blockedBy })}`);
      const article = dialog.getByRole("article", { name: `${recipeName} · ${label("Ready for review", "Pronta para revisão")}`, exact: true }); await article.waitFor();
      await article.getByText(new RegExp(`^${label("Evidence and source excerpts", "Evidências e trechos das fontes")}`)).click();
      assert.ok((await article.locator("blockquote").textContent()).includes("Need a roof inspection."));
      await article.getByLabel(label("Edit proposed value", "Editar valor proposto"), { exact: true }).fill(`Edited in browser ${locale}`);
      for (const width of [320, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `AI review overflow at ${width}px`); }
      const reviewed = page.waitForResponse((response) => /\/api\/ai\/analyses\/[^/]+\/review$/.test(response.url()));
      await article.getByRole("button", { name: label("Approve selected changes", "Aprovar mudanças selecionadas"), exact: true }).click(); assert.equal((await reviewed).status(), 200);
      await dialog.getByRole("article", { name: `${recipeName} · ${label("Applied", "Aplicada")}`, exact: true }).waitFor(); await verify();
      await dialog.getByRole("button", { name: label("Open linked lead", "Abrir lead vinculado"), exact: true }).click();
      await page.getByRole("heading", { name: label("AI · SMS & calls", "IA · SMS e ligações"), exact: true }).waitFor();
      await page.getByRole("article", { name: `${recipeName} · ${label("Applied", "Aplicada")}`, exact: true }).waitFor();
      await page.getByTestId("lead-service-history").waitFor();
      await page.getByLabel("Scheduled", { exact: true }).waitFor();
      await page.keyboard.press("Escape"); assert.equal(await page.getByRole("dialog").count(), 0); assert.deepEqual(errors, []);
      await context.close(); console.log(`AI browser: ${locale}/${theme}, real recipe/binding/queue/evidence/edit/apply, 320/768/1440px passed.`);
    }
  } finally { await browser?.close(); for (const server of servers) await new Promise((done) => server.close(done)); }
}

export async function checkJobberReconciliationBrowser({ apiBase, client, changeSource }) {
  const servers = []; let browser;
  try {
    const origin = await serveIntegrationBuild("crm-web", apiBase, servers);
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    const context = await browser.newContext({ locale: "pt-BR", viewport: { width: 1440, height: 1000 } });
    const cookieAt = client.cookie.indexOf("=");
    await context.addCookies([{ name: client.cookie.slice(0, cookieAt), value: client.cookie.slice(cookieAt + 1), url: origin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage(); const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("scalyns.locale", "pt-BR"));
    await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.goto(`${origin}/?page=jobber&workspaceId=${client.workspaceId}`);
    const root = page.getByTestId("jobber-ops");
    const run = async (label) => {
      const response = page.waitForResponse((item) => item.url().includes("/connectors/jobber/actions/") && item.request().method() === "POST");
      await root.getByRole("button", { name: label, exact: true }).click();
      const result = await response; assert.equal(result.status(), 200, await result.text());
      await root.getByRole("progressbar").waitFor({ state: "detached" });
      await root.getByText("Nenhuma pendência nesta fila", { exact: true }).waitFor();
    };
    await run("Criar contato");
    await root.getByRole("tab", { name: /^Leads/ }).click(); await run("Conciliar lead");
    await page.reload();
    await root.getByRole("tab", { name: /^Contatos.*0/ }).click();
    await root.getByRole("tab", { name: /^Correspondências.*0/ }).click();
    await changeSource();
    await root.getByRole("button", { name: "Atualizar", exact: true }).click();
    await root.getByRole("tab", { name: /^Correspondências.*1/ }).waitFor();
    await run("Conciliar lead");
    await page.reload(); await root.getByRole("tab", { name: /^Correspondências.*0/ }).waitFor();
    await root.getByRole("button", { name: "Histórico conciliado", exact: true }).click();
    assert.equal(await root.getByRole("table").locator("tbody tr").count(), 2);
    assert.equal(await root.getByRole("button", { name: "Conciliar lead", exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    console.log("Jobber real browser/API/PostgreSQL: contact creation, lead reconciliation, changed-source reconciliation, reload persistence and separate history passed.");
  } finally { await browser?.close(); for (const server of servers) await new Promise((done) => server.close(done)); }
}

export async function checkAiPlannerBrowser({ apiBase, client, drain }) {
  const servers = []; let browser;
  try {
    const origin = await serveIntegrationBuild("crm-web", apiBase, servers);
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    const context = await browser.newContext({ locale: "pt-BR", viewport: { width: 1440, height: 1000 } });
    const cookieAt = client.cookie.indexOf("=");
    await context.addCookies([{ name: client.cookie.slice(0, cookieAt), value: client.cookie.slice(cookieAt + 1), url: origin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage(); const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("scalyns.locale", "pt-BR"));
    await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.goto(`${origin}/?page=ai&aiTab=settings&workspaceId=${client.workspaceId}`);
    const template = page.getByRole("heading", { name: "Planejar atividades e solicitações", exact: true }).locator("..");
    await template.getByRole("button", { name: "Personalizar modelo", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Personalizar receita de IA", exact: true });
    assert.equal(await editor.getByRole("checkbox", { name: "Propor atividades com evidências da conversa", exact: true }).isChecked(), true);
    assert.equal(await editor.getByLabel("Quadro de destino das solicitações", { exact: true }).inputValue(), client.ruleInput.config.planner.workRequestBoardId);
    await page.keyboard.press("Escape");
    await page.goto(`${origin}/?page=inbox&conversationId=${client.conversationId}&workspaceId=${client.workspaceId}`);
    await page.getByRole("button", { name: "IA / lead vinculado", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "IA da conversa e lead do CRM", exact: true });
    try { await dialog.getByLabel("Receita de análise").selectOption(client.rule.id, { timeout: 10_000 }); }
    catch (error) { throw new Error(`Planner context: ${await dialog.innerText()}`, { cause: error }); }
    const queued = page.waitForResponse((response) => response.url().endsWith("/api/ai/analyses") && response.request().method() === "POST");
    await dialog.getByRole("button", { name: "Analisar conversa selecionada", exact: true }).click();
    const acknowledged = await queued; assert.equal(acknowledged.status(), 200); const { analysisId } = await acknowledged.json();
    let latest;
    for (let attempt = 0; attempt < 8; attempt++) {
      await drain();
      const snapshot = await (await page.request.get(`${origin}/api/ai/leads/${client.leadId}`, { headers: { "x-workspace-id": client.workspaceId } })).json();
      latest = snapshot.analyses?.find((analysis) => analysis.id === analysisId);
      if (latest?.state !== "pending") break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.equal(latest?.state, "ready", `Planner browser state: ${JSON.stringify(latest && { state: latest.state, jobState: latest.jobState, errorCode: latest.errorCode })}`);
    await dialog.getByRole("button", { name: "Atualizar análises", exact: true }).click();
    const article = dialog.getByRole("article", { name: `${client.rule.name} · Pronta para revisão`, exact: true });
    await article.getByText("Pontos cruciais", { exact: true }).waitFor();
    const activity = article.getByTestId("ai-proposal-activity");
    const request = article.getByTestId("ai-proposal-work_request");
    await activity.getByLabel("Título proposto", { exact: true }).fill("Edited planner call task");
    await request.getByLabel("Título proposto", { exact: true }).fill("Edited planner roof inspection");
    await request.getByLabel("Detalhes propostos", { exact: true }).fill("Human-reviewed roof inspection with scope to confirm with the customer.");
    await request.getByLabel("Prioridade da solicitação", { exact: true }).selectOption("high");
    assert.ok((await activity.textContent()).includes("Please call me"));
    for (const width of [320, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Planner overflow at ${width}px`); }
    const reviewed = page.waitForResponse((response) => /\/api\/ai\/analyses\/[^/]+\/review$/.test(response.url()));
    await article.getByRole("button", { name: "Aprovar mudanças selecionadas", exact: true }).evaluate((element) => { element.click(); element.click(); });
    const response = await reviewed; assert.equal(response.status(), 200, await response.text());
    await dialog.getByTestId("ai-analysis").first().getByText("Aplicada", { exact: true }).waitFor();
    await dialog.getByRole("link", { name: "Atividade", exact: true }).waitFor();
    await dialog.getByRole("link", { name: "Solicitação", exact: true }).waitFor();
    await page.reload(); await page.getByRole("button", { name: "IA / lead vinculado", exact: true }).click();
    await page.getByRole("link", { name: "Atividade", exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log("Planner browser/API/PostgreSQL: recipe controls, crucial points, evidence, editable activity/request, approval dedupe, resource links and reload persistence passed.");
  } finally { await browser?.close(); for (const server of servers) await new Promise((done) => server.close(done)); }
}

export async function checkAiReportsBrowser({ apiBase, client, drain }) {
  const servers = []; let browser;
  try {
    const origin = await serveIntegrationBuild("crm-web", apiBase, servers);
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    for (const [locale, theme] of [["pt-BR", "light"], ["en", "dark"]]) {
      const label = (en, pt) => locale === "pt-BR" ? pt : en;
      const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } });
      const cookieAt = client.cookie.indexOf("=");
      await context.addCookies([{ name: client.cookie.slice(0, cookieAt), value: client.cookie.slice(cookieAt + 1), url: origin, httpOnly: true, sameSite: "Lax" }]);
      const page = await context.newPage(); const errors = []; page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(({ locale, theme }) => { localStorage.setItem("scalyns.locale", locale); localStorage.setItem("scalyns.theme", theme); }, { locale, theme });
      await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
      await page.goto(`${origin}/?page=automations&workspaceId=${client.workspaceId}`);
      await page.getByRole("heading", { name: "Workflows", exact: true }).first().waitFor();
      assert.equal(await page.getByRole("button", { name: label("Test LLM now", "Testar LLM agora"), exact: true }).count(), 0);
      assert.equal(await page.getByRole("heading", { name: label("Scans", "Varreduras"), exact: true }).count(), 0);
      await page.goto(`${origin}/?page=ai&workspaceId=${client.workspaceId}`);
      await page.getByRole("heading", { name: label("Communication AI", "IA de comunicação"), exact: true }).waitFor();
      await page.getByRole("button", { name: label("Generate report now", "Gerar relatório agora"), exact: true }).click();
      const dialog = page.getByRole("dialog", { name: label("Generate report now", "Gerar relatório agora"), exact: true });
      await dialog.locator("select").first().selectOption(client.rule.id);
      const day = await page.evaluate(() => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
      const dateInputs = dialog.locator('input[type="date"]');
      await dateInputs.nth(0).fill(day);
      await dateInputs.nth(1).fill(day);
      const acknowledgment = page.waitForResponse((response) => response.url().endsWith("/api/ai/reports") && response.request().method() === "POST");
      await dialog.getByRole("button", { name: label("Generate now", "Gerar agora"), exact: true }).click();
      const response = await acknowledgment; assert.equal(response.status(), 200, await response.text());
      const { reportId } = await response.json();
      await dialog.waitFor({ state: "detached" });
      let report;
      for (let step = 0; step < 30; step++) {
        await drain();
        const snapshot = await page.request.get(`${origin}/api/ai/reports/${reportId}`, { headers: { "x-workspace-id": client.workspaceId } });
        report = await snapshot.json();
        if (["ready", "partial", "failed", "canceled"].includes(report.state)) break;
      }
      assert.ok(["ready", "partial"].includes(report.state), JSON.stringify({ state: report.state, code: report.errorCode }));
      await page.getByRole("button", { name: label("Refresh", "Atualizar"), exact: true }).click();
      await page.getByTestId("executive-report").getByText(report.executive.overview, { exact: true }).waitFor();
      assert.equal(await page.getByRole("heading", { name: label("Conversations and evidence", "Atendimentos e evidências"), exact: true }).isVisible(), false);
      const updatingEdition = page.waitForResponse((result) => result.url().endsWith(`/api/ai/reports/${reportId}/executive`) && result.request().method() === "POST");
      await page.getByRole("button", { name: label("Refresh executive edition", "Atualizar edição executiva"), exact: true }).click();
      assert.equal((await updatingEdition).status(), 200);
      await page.getByTestId("executive-report").getByText(`${label("Revision", "Revisão")} 2`, { exact: false }).waitFor();
      await page.getByText(label("Internal technical details", "Detalhes técnicos internos"), { exact: true }).click();
      await page.getByRole("heading", { name: label("Conversations and evidence", "Atendimentos e evidências"), exact: true }).waitFor();
      await page.locator('[id^="ai-report-item-"] > summary').first().click();
      await page.getByText(label("Evidence excerpts", "Trechos de evidência"), { exact: false }).first().click();
      assert.ok((await page.locator("blockquote").first().textContent()).includes("Please call me"));
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `AI report overflow at ${width}px`);
      }
      await page.getByRole("button", { name: label("Open action plan", "Abrir plano de ação"), exact: true }).click();
      await page.getByRole("heading", { name: label("Suggested CRM actions", "Ações sugeridas para o CRM"), exact: true }).waitFor();
      await page.getByRole("button", { name: label("Select all", "Selecionar todas"), exact: true }).click();
      await page.locator("article select").first().selectOption(client.membershipId);
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `AI action plan overflow at ${width}px`);
      }
      const applying = page.waitForResponse((result) => result.url().endsWith(`/api/ai/reports/${reportId}/actions`) && result.request().method() === "POST");
      await page.getByRole("button", { name: new RegExp(label("Apply selected", "Aplicar selecionadas")) }).click();
      const applied = await applying; assert.equal(applied.status(), 200, await applied.text());
      const result = await applied.json(); assert.ok(result.results.every((entry) => entry.state === "applied"), JSON.stringify(result));
      await page.getByLabel(label("Action status", "Estado da ação"), { exact: true }).selectOption("applied");
      await page.getByRole("link", { name: label("Open applied record", "Abrir registro aplicado"), exact: true }).first().waitFor();
      const pdf = page.waitForEvent("download"); await page.getByRole("button", { name: "PDF", exact: true }).click();
      const download = await pdf; assert.ok(download.suggestedFilename().endsWith(".pdf"));
      const pdfChunks = []; for await (const chunk of await download.createReadStream()) pdfChunks.push(chunk);
      assert.equal((Buffer.concat(pdfChunks).toString("latin1").match(/\/Type \/Page\b/g) ?? []).length, 2);
      const headers = { "x-workspace-id": client.workspaceId, "x-csrf-token": client.csrf };
      const scanResponse = await page.request.post(`${origin}/api/ai/reconciliation`, { headers, data: { ruleId: client.rule.id, from: day, to: day } });
      assert.equal(scanResponse.status(), 200); const scan = await scanResponse.json();
      const cancel = await page.request.post(`${origin}/api/ai/reconciliation/runs/${scan.runId}/cancel`, { headers }); assert.equal(cancel.status(), 200);
      await page.getByRole("tab", { name: label("Executions", "Execuções"), exact: true }).click();
      await page.getByRole("heading", { name: label("AI monitoring", "Monitoramento de IA"), exact: true }).waitFor();
      await page.getByLabel(label("Scan status", "Estado da varredura"), { exact: true }).waitFor();
      const canceledBadges = page.locator("span").filter({ hasText: new RegExp(`^${label("Canceled", "Cancelada")}$`) });
      assert.equal(await canceledBadges.count(), 0);
      await page.getByLabel(label("Scan status", "Estado da varredura"), { exact: true }).selectOption("canceled");
      await canceledBadges.first().waitFor();
      page.once("dialog", (prompt) => prompt.accept());
      const archiving = page.waitForResponse((entry) => entry.url().endsWith(`/api/ai/reconciliation/runs/${scan.runId}/archive`));
      await page.getByRole("button", { name: label("Archive", "Arquivar"), exact: true }).first().click();
      assert.equal((await archiving).status(), 200);
      await page.getByRole("tab", { name: label("Settings", "Configurações"), exact: true }).click();
      await page.getByRole("heading", { name: label("AI recipes and schedules", "Receitas e agendamentos de IA"), exact: true }).waitFor();
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Separated AI settings overflow at ${width}px`);
      }
      assert.deepEqual(errors, []);
      await context.close(); console.log(`Daily reports browser ${locale}/${theme}: separate pages, generation, evidence, PDF, action approval and canceled history passed.`);
    }
  } finally { await browser?.close(); for (const server of servers) await new Promise((done) => server.close(done)); }
}
