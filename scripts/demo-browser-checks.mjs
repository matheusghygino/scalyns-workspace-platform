/* global console, document, fetch, process, URL, window, setTimeout */
import assert from "node:assert/strict";
import { createServer, request as proxyRequest } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Browser integration uses only built local assets, disposable PostgreSQL and mocked external services. */
export async function checkDemoBrowsers({ erp, crm, expire }) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  assert.ok(process.env.SCALYNS_SITE_DIR, "SCALYNS_SITE_DIR must point to the local Astro repository");
  assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE, "Provide the installed Playwright module path");
  const servers = [];
  async function serve(directory, api) {
    const base = resolve(directory);
    const server = createServer(async (req, res) => {
      if (api && req.url.startsWith("/api/")) {
        const target = new URL(api.base);
        const outgoing = proxyRequest({ hostname: target.hostname, port: target.port, path: req.url.slice(4), method: req.method, headers: req.headers }, (incoming) => { res.writeHead(incoming.statusCode, incoming.headers); incoming.pipe(res); });
        outgoing.on("error", () => { res.writeHead(502); res.end(); }); req.pipe(outgoing); return;
      }
      try {
        const path = new URL(req.url, "http://local.test").pathname;
        let file = resolve(base, `.${decodeURIComponent(path)}`);
        if (file !== base && !file.startsWith(base + sep)) { res.writeHead(403); res.end(); return; }
        try { if ((await stat(file)).isDirectory()) file = resolve(file, "index.html"); }
        catch { file = resolve(base, "index.html"); }
        const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".avif": "image/avif", ".webp": "image/webp" };
        res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }); res.end(await readFile(file));
      } catch { res.writeHead(404); res.end(); }
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done)); servers.push(server);
    const origin = `http://127.0.0.1:${server.address().port}`;
    if (api) api.env.publicAppUrl = origin;
    return origin;
  }
  let browser;
  try {
    const erpOrigin = await serve(resolve(root, "apps/erp-web/dist"), erp);
    const crmOrigin = await serve(resolve(root, "apps/crm-web/dist"), crm);
    const site = await serve(resolve(process.env.SCALYNS_SITE_DIR, "dist"));
    const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
    browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
    for (const [product, lang] of [["erp", "pt"], ["erp", "en"], ["crm", "pt"], ["crm", "en"]]) {
      const context = await browser.newContext({ locale: lang === "pt" ? "pt-BR" : "en-US", viewport: { width: 1440, height: 960 } });
      const page = await context.newPage();
      const errors = []; page.on("pageerror", (error) => errors.push(error.message));
      await page.route("https://**/*", (route) => {
        if (route.request().url().includes("lead-gateway.matheus-hygino.workers.dev")) return route.fallback();
        return route.abort();
      });
      await page.addInitScript(({ duplicate }) => {
        let callback; let serial = 0;
        window.turnstile = { render: (_container, options) => { callback = options.callback; window.__demoSitekey = options.sitekey; return "mock-widget"; }, reset: () => callback?.(""), execute: () => { serial++; const token = `test-fresh-token-${duplicate && serial === 2 ? 1 : serial}`; setTimeout(() => callback(token), 5); } };
      }, { duplicate: product === "erp" && lang === "en" });
      let leads = 0; let leadToken = ""; let attempts = 0;
      const rejectedTokens = new Set();
      const failures = product === "erp" && lang === "pt" ? [
        [400, { error: "bad_request", message: "captcha_failed" }, "verificação de segurança não foi aceita"],
        [503, { error: "captcha_unavailable" }, "serviço de verificação de segurança está temporariamente indisponível"],
        [503, { error: "demo_not_configured" }, "precisa de um ajuste de configuração"],
        [503, { error: "demo_busy" }, "temporariamente cheia"],
      ] : [];
      await page.route("https://lead-gateway.matheus-hygino.workers.dev/**", async (route) => {
        const body = route.request().postData() || ""; leads++;
        assert.ok(body.includes(`${product}-demo`)); assert.ok(body.includes('name="submittedAt"')); assert.match(body, /\d{4}-\d{2}-\d{2}T\d{2}:/);
        assert.match(body, /name="form_id"\r?\n\r?\nscalyns/);
        leadToken = /test-fresh-token-\d+/.exec(body)?.[0]; assert.ok(leadToken);
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"success":true}', headers: { "access-control-allow-origin": "*" } });
      });
      const target = product === "erp" ? erpOrigin : crmOrigin;
      await page.route(`${target}/api/demo/access`, async (route) => {
        if (route.request().method() === "OPTIONS") { await route.fulfill({ status: 204, headers: { "access-control-allow-origin": site, "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" } }); return; }
        const body = route.request().postDataJSON(); attempts++;
        assert.notEqual(body.turnstileToken, leadToken);
        assert.ok(!rejectedTokens.has(body.turnstileToken), "each retry must obtain a new captcha token"); rejectedTokens.add(body.turnstileToken);
        if (product === "erp") assert.equal(body.locale, lang === "pt" ? "pt-BR" : "en"); else assert.equal(body.locale, undefined);
        if (product === "crm") assert.deepEqual(Object.keys(body).sort(), ["email", "name", "turnstileToken"], "legacy CRM contract must remain unchanged");
        const failure = failures[attempts - 1];
        if (failure) { await route.fulfill({ status: failure[0], contentType: "application/json", body: JSON.stringify(failure[1]), headers: { "access-control-allow-origin": site } }); return; }
        await route.continue();
      });
      await page.goto(`${site}/${lang === "en" ? "en/" : ""}${product}?lang=${lang}`);
      assert.ok((await page.title()).includes(`Scalyns ${product.toUpperCase()}`));
      assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), `https://scalyns.com/${lang === "en" ? "en/" : ""}${product}`);
      assert.ok(await page.locator(`a[href="${lang === "en" ? "/en" : ""}/erp"]`).count() >= 1);
      for (const width of [320, 768, 1440]) { await page.setViewportSize({ width, height: 960 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `site overflow at ${width}`); }
      if (process.env.SCALYNS_SCREENSHOT_DIR && product === "erp" && lang === "pt") await page.screenshot({ path: resolve(process.env.SCALYNS_SCREENSHOT_DIR, "scalyns-erp-page-desktop.png") });
      const form = page.locator("[data-demo-form]");
      await form.evaluate((element, origin) => { element.dataset.demoApi = origin; element.querySelector('[name="ts_loaded"]').value = String(Date.now() - 3000); }, target);
      await form.locator('[name="firstName"]').fill("Demo"); await form.locator('[name="lastName"]').fill("Visitor");
      await form.locator('[name="email"]').fill("browser@example.test"); await form.locator('[name="phone"]').fill(lang === "pt" ? "27999998888" : "+1 617 555 0100"); await form.locator('[name="consent"]').check();
      await form.locator("[data-submit-button]").click();
      assert.equal(await page.evaluate(() => window.__demoSitekey), "0x4AAAAAACBtETYrmppk61_g");
      if (product === "erp" && lang === "pt") {
        for (let index = 0; index < failures.length; index++) {
          await form.locator("[data-result]").filter({ hasText: failures[index][2] }).waitFor();
          assert.equal(leads, 1); assert.equal(attempts, index + 1);
          await form.locator("[data-submit-button]").click();
        }
      } else if (product === "erp" && lang === "en") {
        await form.locator("[data-result]").filter({ hasText: "security check was not accepted" }).waitFor();
        assert.equal(leads, 1); assert.equal(attempts, 0, "a duplicated widget token must not reach the API");
        await form.locator("[data-submit-button]").click();
      }
      await page.waitForURL(`${target}/**`);
      await page.locator("[data-demo-banner]").waitFor();
      assert.equal(leads, 1, "retry must not duplicate a previously captured lead");
      assert.equal(await page.getByRole("button", { name: /^(Configurações|Settings)$/ }).count(), 0);
      if (product === "erp") {
        await page.getByRole("heading", { name: lang === "pt" ? "Dashboard de gestão" : "Business dashboard", exact: true }).waitFor();
        const workspaceId = new URL(page.url()).searchParams.get("workspaceId"); assert.ok(workspaceId);
        const currency = await page.evaluate(async (workspace) => { const response = await fetch("/api/erp/dashboard/analytics", { headers: { "x-workspace-id": workspace } }); return (await response.json()).dashboard.currency; }, workspaceId);
        assert.equal(currency, lang === "pt" ? "BRL" : "USD");
        await page.setViewportSize({ width: 320, height: 740 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
        assert.ok(await page.locator("#scalyns-main").evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
        if (process.env.SCALYNS_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.SCALYNS_SCREENSHOT_DIR, `erp-demo-${lang}-mobile.png`) });
        await expire(workspaceId); await page.reload();
        await page.getByRole("heading", { name: lang === "pt" ? "Sua demonstração terminou" : "Your demo has ended" }).waitFor();
        assert.equal(await page.locator('a[href*="/erp?"]').count(), 1);
      } else {
        await page.goto(`${target}/?page=settings`);
        await page.getByRole("heading", { name: "Unavailable in the demo" }).waitFor();
        assert.equal(await page.locator("input[type=email]").count(), 0);
        await page.goto(`${target}/?invitation=fake`);
        await page.getByRole("heading", { name: "Your demo has ended" }).waitFor();
      }
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`PASS browser: ${product.toUpperCase()} ${lang}, form capture/access, mobile layout and demo restrictions`);
    }
  } finally {
    if (browser) await browser.close();
    await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
  }
}
