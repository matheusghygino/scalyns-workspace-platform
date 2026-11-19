/* global document, localStorage, process, URL */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

/** Exercise the shipped CRM image and ensure campaign action menus are not clipped. */
export async function checkEmailCampaignMenus({ crmBase, apiBase, cookie, workspaceId }) {
  assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE, "Email campaign coverage requires Playwright");
  const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
  try {
    for (const [locale, theme] of [["pt-BR", "light"], ["pt-BR", "dark"], ["en", "light"], ["en", "dark"]]) {
      const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } });
      const separator = cookie.indexOf("=");
      await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: apiBase, httpOnly: true, sameSite: "Lax" }]);
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(({ locale, theme }) => {
        localStorage.setItem("scalyns.locale", locale);
        localStorage.setItem("scalyns.theme", theme);
      }, { locale, theme });
      const t = (en, pt) => locale === "pt-BR" ? pt : en;
      const date = "2026-11-02T18:00:00.000Z";
      const campaign = (id, name, status) => ({
        createdAt: date,
        id,
        name,
        startedAt: date,
        stats: { bounced: 0, clicked: 1, delivered: 14, failed: 0, opened: 10, sent: 20, total: 20, unsubscribed: 0 },
        status,
        subject: name,
      });
      await page.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname !== "127.0.0.1") return route.abort();
        if (url.origin === apiBase && url.pathname === "/email/campaigns") {
          return route.fulfill({ json: { campaigns: [
            campaign("campaign-1", "re-engagement-1", "completed"),
            campaign("campaign-2", "teste", "completed"),
            campaign("campaign-3", "WELCOMEBACK", "cancelled"),
          ] } });
        }
        return route.continue();
      });

      await page.goto(`${crmBase}/?page=email-marketing&workspaceId=${workspaceId}`);
      await page.getByRole("tab", { name: new RegExp(`^${t("Campaigns", "Campanhas")}`) }).click();
      await page.getByText("WELCOMEBACK", { exact: true }).first().waitFor();
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      assert.equal(await page.locator("html").getAttribute("lang"), locale);

      const table = page.locator("table").filter({ hasText: t("Campaign", "Campanha") }).first();
      const rows = table.locator("tbody tr");
      assert.equal(await rows.count(), 3);
      const actions = t("Campaign actions", "A\u00e7\u00f5es da campanha");
      const menu = await openLastCampaignMenu(page, rows.last().getByRole("button", { name: actions, exact: true }));
      assert.equal(await menu.getByRole("menuitem").count(), 3);
      assert.deepEqual(await paintedMenuItems(menu), [true, true, true], `Campaign menu items are clipped for ${locale}/${theme}`);

      await page.getByRole("heading", { name: "Email Marketing", exact: true }).click();
      await menu.waitFor({ state: "detached" });
      await page.setViewportSize({ width: 390, height: 844 });
      const mobileActions = page.getByRole("button", { name: actions, exact: true });
      const mobileMenu = await openLastCampaignMenu(page, mobileActions.last());
      assert.equal(await mobileMenu.getByRole("menuitem").count(), 3);
      assert.deepEqual(await paintedMenuItems(mobileMenu), [true, true, true], `Mobile campaign menu items are clipped for ${locale}/${theme}`);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`Email campaign menus passed: ${locale}/${theme}, desktop and mobile.`);
    }
  } finally {
    await browser.close();
  }
}

async function openLastCampaignMenu(page, trigger) {
  await trigger.click();
  const menu = page.getByRole("menu");
  await menu.waitFor();
  return menu;
}

async function paintedMenuItems(menu) {
  return menu.locator('[role="menuitem"]').evaluateAll((nodes) => nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return Boolean(target && (target === node || node.contains(target)));
  }));
}
