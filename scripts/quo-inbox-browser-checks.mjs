/* global console, localStorage, process, URL */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

/** Real packaged CRM/API plus synthetic PostgreSQL records. External browser requests are blocked. */
export async function checkQuoInboxBrowser({ crmBase, apiBase, cookie, workspaceId, seedNewActivity }) {
  assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE);
  const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
  try {
    const context = await browser.newContext({ locale: "pt-BR", viewport: { width: 1630, height: 1000 } });
    const at = cookie.indexOf("="); await context.addCookies([{ name: cookie.slice(0, at), value: cookie.slice(at + 1), url: apiBase, httpOnly: true, sameSite: "Lax" }]);
    await context.addInitScript(() => { localStorage.setItem("scalyns.locale", "pt-BR"); localStorage.setItem("scalyns.theme", "dark"); });
    const page = await context.newPage(); const errors = []; const requests = [];
    page.on("pageerror", (error) => errors.push(error.message)); page.on("request", (request) => requests.push(request.url()));
    await page.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.goto(`${crmBase}/?page=inbox&workspaceId=${workspaceId}`);
    await page.getByRole("heading", { name: "Amelia Ng", exact: true }).waitFor();
    await page.getByText(/100 carregadas \/ 121/).waitFor();
    await page.getByText("Atividade mais recente importada", { exact: false }).first().waitFor();
    await page.getByRole("button", { name: "Carregar mais conversas", exact: true }).click();
    await page.getByText(/121 carregadas \/ 121/).waitFor();
    assert.ok(requests.some((url) => url.includes("communications/conversations?") && url.includes("cursor=")));
    await seedNewActivity();
    await page.getByRole("button", { name: /Morning customer/ }).waitFor({ timeout: 40_000 });
    await page.getByRole("heading", { name: "Amelia Ng", exact: true }).waitFor();
    const first = page.locator("aside").filter({ has: page.getByPlaceholder("Search conversations") }).locator("button").filter({ has: page.locator("div.truncate.font-semibold") }).first();
    assert.ok((await first.textContent()).includes("Morning customer"));
    await page.getByPlaceholder("Search conversations").fill("Morning customer"); await page.getByPlaceholder("Search conversations").press("Enter");
    await page.getByText(/1 carregadas \/ 1/).waitFor(); await page.getByRole("heading", { name: "Morning customer", exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log("Quo Inbox browser passed: real names, 121 records, load-more, live recent activity, retained selection and server-side search.");
  } finally { await browser.close(); }
}
