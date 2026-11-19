/* global document, localStorage, window, console, process, setTimeout, URL */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Exercise the shipped CRM image with a real local session and synthetic Jobber responses. */
export async function checkJobberOpsBrowsers({ crmBase, apiBase, cookie, workspaceId }) {
  assert.ok(process.env.SCALYNS_PLAYWRIGHT_MODULE, "Jobber Ops coverage requires Playwright");
  const { chromium } = await import(pathToFileURL(process.env.SCALYNS_PLAYWRIGHT_MODULE).href);
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SCALYNS_CHROME_PATH || undefined });
  try {
    for (const [locale, theme] of [["pt-BR", "light"], ["pt-BR", "dark"], ["en", "light"], ["en", "dark"]]) {
      const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } });
      const index = cookie.indexOf("=");
      await context.addCookies([{ name: cookie.slice(0, index), value: cookie.slice(index + 1), url: apiBase, httpOnly: true, sameSite: "Lax" }]);
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(({ locale, theme }) => {
        localStorage.setItem("scalyns.locale", locale); localStorage.setItem("scalyns.theme", theme);
      }, { locale, theme });
      const fixture = makeFixture();
      const requests = [];
      let loads = 0;
      let offline = false;
      let failSecond = true;
      const t = (en, pt) => locale === "pt-BR" ? pt : en;
      await page.route("**/*", async (route) => {
        const request = route.request(); const url = new URL(request.url());
        if (url.hostname !== "127.0.0.1") return route.abort();
        if (url.origin !== apiBase) return route.continue();
        if (url.pathname === "/connectors/jobber/reconciliation") {
          loads++;
          return route.fulfill({ status: offline ? 503 : 200, json: offline ? { error: "synthetic_list_unavailable" } : fixture });
        }
        if (url.pathname === "/contacts/search") {
          const query = (url.searchParams.get("q") || "").toLowerCase();
          const contacts = query.includes("second")
            ? [{ contact: { id: "contact-existing-2", fullName: "Second CRM contact", primaryEmail: "second@example.test" } }]
            : [{ contact: { id: "contact-existing", fullName: "Existing CRM contact", primaryPhone: "+15005550123" } }];
          return route.fulfill({ json: { contacts } });
        }
        if (url.pathname === "/leads/search") return route.fulfill({ json: { leads: [{ id: "lead-existing", title: "Existing CRM lead", status: "open" }] } });
        if (url.pathname.startsWith("/connectors/jobber/actions/")) {
          const body = request.postDataJSON(); const action = url.pathname.split("/").at(-1);
          assert.ok(request.headers()["x-csrf-token"], "Jobber actions must still use session CSRF");
          assert.equal(request.headers()["x-workspace-id"], workspaceId);
          requests.push({ action, body });
          await new Promise((done) => setTimeout(done, 150));
          if (action === "batch") {
            const results = body.items.map((item) => {
              if (item.jobberId === "client-1" && failSecond) { failSecond = false; return { error: "synthetic_contact_conflict", key: item.key, ok: false }; }
              if (body.action === "create-contact" || body.action === "link-contact") fixture.queues.clientsMissingCrmContact = fixture.queues.clientsMissingCrmContact.filter((row) => row.jobberClient.jobberId !== item.jobberId);
              if (body.action === "create-lead" || body.action === "link-lead") fixture.queues.jobsMissingCrmLead = fixture.queues.jobsMissingCrmLead.filter((row) => row.jobberJob.jobberId !== item.jobberId);
              if (body.action === "move-stage") fixture.queues.serviceProgressLeads = [];
              if (body.action === "review-stage") fixture.queues.completedJobsWithOpenCrmLead = [];
              if (body.action === "apply-recurring") fixture.queues.recurringClientSignals = [];
              return { created: true, key: item.key, ok: true };
            });
            return route.fulfill({ json: { results } });
          }
          if (body.jobberClientId === "client-1" && failSecond) {
            failSecond = false;
            return route.fulfill({ status: 409, json: { error: "synthetic_contact_conflict" } });
          }
          if (action === "create-contact" || action === "link-contact") fixture.queues.clientsMissingCrmContact = fixture.queues.clientsMissingCrmContact.filter((item) => item.jobberClient.jobberId !== body.jobberClientId);
          if (action === "create-lead" || action === "link-lead") fixture.queues.jobsMissingCrmLead = fixture.queues.jobsMissingCrmLead.filter((item) => item.jobberJob.jobberId !== body.jobberJobId);
          if (action === "move-stage") fixture.queues.serviceProgressLeads = [];
          if (action === "review-stage") fixture.queues.completedJobsWithOpenCrmLead = [];
          if (action === "apply-recurring") fixture.queues.recurringClientSignals = [];
          return route.fulfill({ json: { ok: true } });
        }
        return route.continue();
      });

      await page.goto(`${crmBase}/?page=jobber&workspaceId=${workspaceId}`);
      const root = page.getByTestId("jobber-ops");
      await root.getByRole("tab", { name: new RegExp(`^${t("Contacts", "Contatos")}.*50`) }).waitFor();
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
      assert.equal(await page.locator("html").getAttribute("lang"), locale);
      const table = root.getByRole("table", { name: t("Jobber review items", "Itens de revisão Jobber") });
      assert.equal(await table.locator("tbody tr").count(), 50);

      for (const width of [320, 390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `Document overflow: ${locale}/${theme}/${width}`);
        const geometries = await root.locator('button, input[type="checkbox"]').evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length && !node.closest('[role="tablist"]')).map((node) => {
          const rect = node.getBoundingClientRect();
          const bounds = { label: node.getAttribute("aria-label") || node.textContent, x: Math.max(0, rect.x), y: Math.max(0, rect.y), r: Math.min(window.innerWidth, rect.right), b: Math.min(window.innerHeight, rect.bottom) };
          // Rows outside a scroll container have DOM rectangles but are not painted there.
          for (let parent = node.parentElement; parent; parent = parent.parentElement) {
            const style = window.getComputedStyle(parent); const clip = parent.getBoundingClientRect();
            if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { bounds.x = Math.max(bounds.x, clip.left); bounds.r = Math.min(bounds.r, clip.right); }
            if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { bounds.y = Math.max(bounds.y, clip.top); bounds.b = Math.min(bounds.b, clip.bottom); }
          }
          return bounds;
        }).filter((rect) => rect.r > rect.x && rect.b > rect.y));
        for (let a = 0; a < geometries.length; a++) for (let b = a + 1; b < geometries.length; b++) {
          const one = geometries[a], two = geometries[b];
          assert.ok(!(Math.min(one.r, two.r) - Math.max(one.x, two.x) > 2 && Math.min(one.b, two.b) - Math.max(one.y, two.y) > 2), `Overlapping controls: ${width}px ${one.label} / ${two.label}`);
        }
        if (process.env.SCALYNS_JOBBER_SCREENSHOTS && [390, 1440].includes(width)) {
          await page.screenshot({ path: resolve(process.env.SCALYNS_JOBBER_SCREENSHOTS, `jobber-ops-${locale}-${theme}-${width}.png`), fullPage: true });
        }
      }

      await page.setViewportSize({ width: 1440, height: 1000 });
      const search = root.getByRole("textbox", { name: t("Search this queue", "Buscar nesta fila") });
      await search.fill("+15005550005");
      assert.equal(await table.locator("tbody tr").count(), 1);
      await search.fill("nãme-does-not-exist");
      await root.getByText(t("No matching records", "Nenhum resultado encontrado"), { exact: true }).waitFor();
      await search.fill("");
      await table.locator("tbody tr").nth(0).getByRole("checkbox").check();
      await table.locator("tbody tr").nth(1).getByRole("checkbox").check();
      await root.getByRole("button", { name: new RegExp(`^${t("Link suggested contacts", "Vincular contatos sugeridos")}`) }).waitFor();
      await root.getByRole("button", { name: t("Link selected to existing records", "Vincular selecionados a registros existentes"), exact: true }).click();
      const bulkDialog = page.getByRole("dialog", { name: t("Link selected items to existing contacts", "Vincular selecionados a contatos existentes"), exact: true }); await bulkDialog.waitFor();
      const bulkSearch = bulkDialog.getByRole("textbox", { name: t("Search CRM records", "Buscar registros CRM") });
      await bulkSearch.fill("Existing");
      await bulkDialog.getByRole("button", { name: t("Add", "Adicionar"), exact: true }).click();
      await bulkSearch.fill("Second");
      await bulkDialog.getByRole("button", { name: t("Add", "Adicionar"), exact: true }).click();
      await bulkDialog.getByRole("heading", { name: t("Pair each item", "Associar cada item"), exact: true }).waitFor();
      assert.equal(await bulkDialog.getByRole("combobox").count(), 2, "Two selected items must be independently assignable");
      await page.keyboard.press("Escape"); await bulkDialog.waitFor({ state: "detached" });
      await root.getByRole("button", { name: t("Clear", "Limpar"), exact: true }).click();
      await root.getByRole("button", { name: t("Select page", "Selecionar página"), exact: true }).click();
      await root.getByRole("button", { name: `${t("Create contacts", "Criar contatos")} (50)`, exact: true }).waitFor();
      assert.equal(requests.length, 0, "Selection alone must not execute actions");
      assert.equal(await table.locator('tbody input[type="checkbox"]:checked').count(), 50, "Default page loads 100 records; the 50-item fixture is fully visible");
      await root.getByRole("button", { name: t("Clear", "Limpar"), exact: true }).click();

      await table.locator("tbody tr").first().getByRole("button", { name: t("Details", "Detalhes"), exact: true }).click();
      const candidateDrawer = page.getByRole("dialog", { name: t("Record details", "Detalhes do registro") });
      await candidateDrawer.getByText(t("Possible CRM matches", "Possíveis correspondências no CRM"), { exact: true }).waitFor();
      await candidateDrawer.getByRole("button", { name: t("Link this record", "Vincular este registro"), exact: true }).waitFor();
      await page.keyboard.press("Escape"); await candidateDrawer.waitFor({ state: "detached" });

      const firstRows = table.locator("tbody tr");
      await firstRows.nth(0).getByRole("checkbox").check();
      await firstRows.nth(1).getByRole("checkbox").check();
      const beforeBatch = loads;
      const run = root.getByRole("button", { name: `${t("Create contacts", "Criar contatos")} (2)`, exact: true });
      await run.evaluate((element) => { element.click(); element.click(); });
      await root.getByRole("progressbar").waitFor();
      assert.equal(await table.isVisible(), true, "Do not unmount the list during a batch");
      await root.getByText(t("1 completed · 1 failed.", "1 concluído(s) · 1 falha(s)."), { exact: true }).waitFor();
      await root.getByRole("progressbar").waitFor({ state: "detached" });
      assert.equal(requests.length, 1, "Rapid repeated clicks must not duplicate the batch");
      assert.equal(loads, beforeBatch, "Batch completion must update the queue locally without reloading Jobber Ops");
      assert.equal(await table.locator('tbody input[type="checkbox"]:checked').count(), 1);
      await root.getByRole("button", { name: `${t("Create contacts", "Criar contatos")} (1)`, exact: true }).click();
      await root.getByText(t("1 completed · 0 failed.", "1 concluído(s) · 0 falha(s)."), { exact: true }).waitFor();
      await root.getByRole("progressbar").waitFor({ state: "detached" });

      // Linking stays in an accessible drawer, not inside the table layout.
      await table.locator("tbody tr").first().getByRole("button", { name: t("Details", "Detalhes"), exact: true }).click();
      const drawer = page.getByRole("dialog", { name: t("Record details", "Detalhes do registro") });
      await drawer.getByRole("button", { name: t("Link existing", "Vincular existente"), exact: true }).click();
      await drawer.getByRole("textbox", { name: t("Search CRM records", "Buscar registros CRM") }).fill("Existing");
      await drawer.getByRole("button", { name: t("Link", "Vincular"), exact: true }).click();
      await drawer.waitFor({ state: "detached" });
      await root.getByRole("progressbar").waitFor({ state: "detached" });
      assert.equal(requests.at(-1).body.contactId, "contact-existing");

      for (const [tab, action, label] of [
        [t("Leads", "Leads"), "create-lead", t("Reconcile lead", "Conciliar lead")],
        [t("Stages", "Etapas"), "move-stage", t("Move lead", "Mover lead")],
        [t("Closings", "Fechamentos"), "review-stage", t("Mark as won", "Marcar como ganho")],
        [t("Recurring", "Recorrência"), "apply-recurring", t("Apply recurrence", "Aplicar recorrência")],
      ]) {
        await root.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
        await table.locator("tbody tr").first().getByRole("button", { name: label, exact: true }).click();
        await root.getByRole("progressbar").waitFor();
        await root.getByRole("progressbar").waitFor({ state: "detached" });
        assert.equal(requests.at(-1).action, action);
        if (action === "move-stage") assert.equal(requests.at(-1).body.stageId, "stage-service");
        if (action === "apply-recurring") assert.equal(requests.at(-1).body.tag, "repeat-customer");
      }
      await root.getByRole("tab", { name: new RegExp(`^${t("Matched", "Correspondências")}`) }).click();
      await root.getByText(t("Nothing to review in this queue", "Nenhuma pendência nesta fila"), { exact: true }).waitFor();
      await root.getByRole("button", { name: t("Reconciled history", "Histórico conciliado"), exact: true }).click();
      assert.equal(await table.locator("tbody tr").count(), 1);
      assert.equal(await table.getByRole("button", { name: "Review only" }).count(), 0);
      assert.equal(await table.getByRole("button", { name: t("Reconcile lead", "Conciliar lead"), exact: true }).count(), 0, "Resolved matches are reference items, not pending creations");
      await table.getByRole("button", { name: t("Details", "Detalhes"), exact: true }).click();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached" });

      offline = true;
      await root.getByRole("button", { name: t("Refresh", "Atualizar"), exact: true }).click();
      await root.getByRole("alert").waitFor();
      assert.equal(await table.isVisible(), true, "A failed refresh must preserve the current view");
      offline = false;
      await root.getByRole("button", { name: t("Refresh", "Atualizar"), exact: true }).click();
      await root.getByRole("alert").waitFor({ state: "detached" });
      await page.setViewportSize({ width: 390, height: 844 });
      await root.getByRole("combobox", { name: t("Review queue", "Fila de revisão"), exact: true }).selectOption("contacts");
      const mobileRows = root.locator("article:visible");
      await mobileRows.first().getByRole("checkbox").check();
      await root.getByRole("button", { name: `${t("Create contacts", "Criar contatos")} (1)`, exact: true }).waitFor();
      await root.getByRole("button", { name: t("Clear", "Limpar"), exact: true }).click();
      await mobileRows.first().getByRole("button", { name: t("Details", "Detalhes"), exact: true }).click();
      const mobileDrawer = page.getByRole("dialog");
      assert.ok((await mobileDrawer.boundingBox()).width <= 390, "Drawer must fit the mobile viewport");
      await page.keyboard.press("Escape");
      await mobileDrawer.waitFor({ state: "detached" });
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`Jobber Ops passed: ${locale}/${theme}, 320–1920px, overlap/overflow, search/paging, selection, batch dedupe/partial failure, drawer/linking, create/move/won/recurrence, refresh failure.`);
    }
  } finally { await browser.close(); }
}

function makeFixture() {
  const date = "2026-10-31T18:00:00.000Z";
  const job = { jobberId: "job-1", clientName: "Alexandra Montgomery Cleaning and Property Management Services", jobNumber: "12345", title: "Complete office and shared facilities cleaning", jobStatus: "COMPLETED", jobType: "ONE_OFF", totalAmount: "1234.56", currency: "USD", completedAt: date, jobberCreatedAt: date, syncedAt: date };
  const lead = { id: "lead-1", title: "Alexandra Montgomery — Commercial cleaning agreement", status: "open" };
  return {
    connected: true, connector: { id: "connection-synthetic", label: "Jobber", status: "connected", lastSyncAt: date },
    summary: { clientsImported: 500, jobsImported: 500, contactsChecked: 1800, leadsChecked: 1000 },
    queues: {
      clientsMissingCrmContact: Array.from({ length: 50 }, (_, index) => ({
        candidates: index === 0 ? [{ contactId: "contact-existing", email: "existing@example.test", name: "Existing CRM contact", phone: "+15005550123", reason: "telefone", score: 98, strategy: "phone" }] : undefined,
        jobberClient: { jobberId: `client-${index}`, name: index === 0 ? "Alexandra Montgomery and a very long client name for readable wrapping on small screens" : `Client ${String(index).padStart(2, "0")} Cleaning and Property Services`, primaryEmail: `client${index}@example.test`, primaryPhone: `+1500555${String(index).padStart(4, "0")}`, jobberCreatedAt: date, syncedAt: date }, reason: "No CRM match by phone or email.",
      })),
      jobsMissingCrmLead: [{ jobberJob: job, reason: "No matching CRM lead." }],
      serviceProgressLeads: [{ jobberVisit: { jobberId: "visit-1", clientName: job.clientName, title: job.title, startAt: date, visitStatus: "SCHEDULED" }, crmLead: lead, targetStage: { id: "stage-service", name: "Service scheduled and awaiting confirmation" }, confidence: 100, serviceStatus: "scheduled" }],
      completedJobsWithOpenCrmLead: [{ jobberJob: job, crmLead: lead, confidence: 100 }],
      recurringClientSignals: [{ crmLead: lead, avgDays: 14, jobCount: 8, lastJobAt: date, recurringTag: "repeat-customer", targetStage: { id: "stage-recurring", name: "Recurring customers" } }],
      existingCrmCardsWithJobberActivity: [{ jobberJob: job, crmLead: lead, confidence: 100, strategy: "linked", reconciled: true }],
      reconciledCrmRecords: [{ kind: "lead", jobberJob: job, crmLead: lead }],
    },
  };
}
