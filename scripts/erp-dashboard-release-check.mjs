/* global document, localStorage, process, StorageEvent, URL, window */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { join } from "node:path";

/** Seed only the caller's disposable database, using API mutations plus explicit fixture dates. */
export async function seedDashboardRelease({ request, sql }) {
  const now = new Date(); const today = now.toISOString().slice(0, 10); const first = `${today.slice(0, 7)}-01`;
  const day = (index) => `${today.slice(0, 7)}-${String(Math.min(index, Number(today.slice(-2)))).padStart(2, "0")}`;
  const shifted = (days) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
  const previousDay = new Date(Date.parse(first) - 86_400_000).toISOString().slice(0, 10);
  const customers = [];
  for (const displayName of ["Orion Engenharia", "Atlas Comércio", "Northside Services"]) customers.push((await request("/erp/customers", { method: "POST", body: { displayName } })).payload.customer);
  const products = [];
  for (const [name, salesPrice, costPrice, reorderPoint, quantity] of [["Kit de manutenção", 450, 190, 8, 3], ["Equipamento de rede", 1250, 780, 4, 18], ["Sensor industrial", 320, 140, 5, 0], ["Peça sem custo", 80, undefined, 2, 6]]) {
    const item = (await request("/erp/items", { method: "POST", body: { name, itemType: "product", trackInventory: true, salesPrice, costPrice, reorderPoint, currency: "BRL" } })).payload.item;
    if (quantity) await request("/erp/inventory/movements", { method: "POST", body: { itemId: item.id, type: "in", quantity } });
    products.push(item);
  }
  const invoiceIds = [];
  const bill = async (customer, amount, date, dueDate, currency = "BRL", payment = 0, item = null) => {
    const draft = (await request("/erp/invoices", { method: "POST", body: { customerId: customer.id, currency, dueDate, lines: [{ name: item?.name ?? "Serviço de implantação", itemId: item?.id, quantity: 1, unitPrice: amount, lineType: item ? "product" : "service" }] } })).payload.invoice;
    await request(`/erp/invoices/${draft.id}/issue`, { method: "POST" });
    assert.match(draft.id, /^[a-f0-9-]{36}$/);
    await sql(`update erp_invoices set issue_date='${date}'::date, issued_at='${date}'::date where id='${draft.id}'::uuid`);
    if (payment) await request(`/erp/invoices/${draft.id}/payments`, { method: "POST", body: { amount: payment, paymentDate: date } });
    invoiceIds.push(draft.id);
    return draft;
  };
  await bill(customers[0], 12500, day(3), shifted(-12), "BRL", 4000);
  await bill(customers[1], 7200, day(9), shifted(4), "BRL", 2200, products[1]);
  await bill(customers[2], 4350, day(14), shifted(12), "BRL", 4350);
  await bill(customers[0], 3600, day(18), shifted(21), "BRL", 0, products[0]);
  await bill(customers[1], 1800, day(21), shifted(28), "BRL", 0, products[2]);
  await bill(customers[0], 18000, previousDay, shifted(-32), "BRL", 6000);
  await bill(customers[0], 1600, day(4), shifted(7), "USD", 400);
  for (const [name, amount, dueDate, date] of [["Equipe e operação", 6800, shifted(-5), day(2)], ["Fornecedores", 4200, shifted(5), day(10)], ["Marketing", 1800, shifted(11), day(12)], ["Infraestrutura", 1250, shifted(20), day(15)], ["Impostos e taxas", 2300, shifted(27), day(20)], ["Operação anterior", 9800, shifted(-9), previousDay]]) {
    const category = (await request("/erp/expense-categories", { method: "POST", body: { name } })).payload.category;
    await request("/erp/expenses", { method: "POST", body: { description: name, amount, categoryId: category.id, issueDate: date, dueDate } });
  }
  for (let index = 0; index < 7; index++) {
    const quote = (await request("/erp/quotes", { method: "POST", body: { customerId: customers[index % customers.length].id, lines: [{ name: `Projeto ${index + 1}`, quantity: 1, unitPrice: 3000 + index * 1250 }] } })).payload.quote;
    if (index === 6) continue;
    await request(`/erp/quotes/${quote.id}/send`, { method: "POST" });
    if (index < 3) { await request(`/erp/quotes/${quote.id}/accept`, { method: "POST" }); if (index < 2) { const order = (await request(`/erp/quotes/${quote.id}/convert-to-order`, { method: "POST" })).payload.order; await request(`/erp/orders/${order.id}/confirm`, { method: "POST" }); } }
    if (index === 3) await request(`/erp/quotes/${quote.id}/reject`, { method: "POST", body: { reason: "Prazo comercial" } });
  }
  const dashboard = (await request(`/erp/dashboard/analytics?from=${first}&to=${today}&currency=BRL`)).payload.dashboard;
  assert.equal(dashboard.current.billed, "29450.00");
  assert.equal(dashboard.current.received, "10550.00");
  assert.equal(dashboard.current.expenses, "16450.00"); // Includes the original 100.00 partial expense.
  assert.ok(dashboard.snapshot.stockouts >= 1);
  assert.equal(dashboard.topCustomers.length, 3);
  return { today, first, invoiceIds, dashboard };
}

export async function checkDashboardBrowser({ page, context, fixture, workspaceId, request, pass }) {
  const root = page.locator('[data-erp-dashboard="analytics"]');
  await root.getByRole("heading", { name: "Dashboard de gestão", exact: true }).waitFor();
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29.450,00" }).waitFor();
  assert.equal(await page.locator("[data-widget]").count(), 10);
  assert.equal(await page.locator('[data-widget="trend"] .recharts-surface').count(), 1);
  assert.ok(await page.locator('[data-widget="insights"]').innerText().then((value) => value.includes("Cobranças precisam de atenção")));
  pass("browser: analytical dashboard renders populated financial/sales/stock KPIs and real charts");

  await page.locator('[data-kpi="billed"]').click();
  let dialog = page.getByRole("dialog", { name: "Faturamento", exact: true });
  await dialog.getByText("Orion Engenharia", { exact: true }).first().waitFor();
  assert.equal(await dialog.locator("tbody tr").count(), 5);
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(await page.locator('[data-kpi="billed"]').evaluate((element) => element === document.activeElement), true);
  pass("browser: KPI drilldown matches the filtered invoice set and restores keyboard focus");

  if (process.env.SCALYNS_SCREENSHOT_DIR) {
    await page.locator("#scalyns-main").evaluate((element) => { element.scrollTop = 0; });
    await page.screenshot({ path: join(process.env.SCALYNS_SCREENSHOT_DIR, "erp-dashboard-v1.8.0-desktop-light.png") });
    await page.evaluate(() => { localStorage.setItem("scalyns.theme", "dark"); window.dispatchEvent(new StorageEvent("storage", { key: "scalyns.theme", newValue: "dark" })); });
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    await page.waitForFunction(() => {
      const card = document.querySelector('[data-kpi="billed"]'); const header = document.querySelector('[data-erp-dashboard="analytics"] > header');
      return card && header && window.getComputedStyle(card).backgroundColor === window.getComputedStyle(header).backgroundColor;
    });
    await page.screenshot({ path: join(process.env.SCALYNS_SCREENSHOT_DIR, "erp-dashboard-v1.8.0-desktop-dark.png") });
    await page.locator("#scalyns-main").evaluate((element) => { element.scrollTop = 720; });
    await page.screenshot({ path: join(process.env.SCALYNS_SCREENSHOT_DIR, "erp-dashboard-v1.8.0-charts-dark.png") });
  }

  await root.getByRole("button", { name: "Financeiro", exact: true }).click();
  await page.locator('[data-kpi="overdueReceivables"]').click();
  dialog = page.getByRole("dialog", { name: "Recebíveis vencidos", exact: true });
  await dialog.locator("tbody tr").first().waitFor();
  assert.equal(await dialog.locator("tbody tr").count(), 2);
  await page.keyboard.press("Escape");
  await root.getByRole("button", { name: "Comercial", exact: true }).click();
  await page.locator('[data-kpi="approvalRate"]').filter({ hasText: "75%" }).waitFor();
  await root.getByRole("button", { name: "Estoque", exact: true }).click();
  await page.locator('[data-kpi="stockouts"]').click();
  dialog = page.getByRole("dialog", { name: "Produtos sem estoque", exact: true });
  await dialog.getByText("Sensor industrial", { exact: true }).first().waitFor();
  assert.equal(await dialog.locator("tbody tr").count(), 1);
  await page.keyboard.press("Escape");
  await root.getByRole("button", { name: "Visão executiva", exact: true }).click();
  pass("browser: financial, sales and inventory views expose accurate KPIs and scoped drilldowns");

  const currency = page.getByLabel("Moeda", { exact: true });
  await currency.selectOption("USD");
  let next = page.waitForResponse((response) => response.url().includes("/erp/dashboard/analytics?") && response.url().includes("currency=USD") && response.status() === 200);
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  await next;
  await page.locator('[data-kpi="billed"]').filter({ hasText: "1.600,00" }).waitFor();
  assert.ok((await page.locator('[data-kpi="billed"]').innerText()).includes("US$"));
  await currency.selectOption("BRL");
  next = page.waitForResponse((response) => response.url().includes("/erp/dashboard/analytics?") && response.url().includes("currency=BRL") && response.status() === 200);
  await page.getByRole("button", { name: "Aplicar", exact: true }).click(); await next;
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29.450,00" }).waitFor();
  pass("browser: currency changes query the API and never combine BRL and USD values");

  await page.getByLabel("De", { exact: true }).fill("2023-01-01");
  await page.getByLabel("Até", { exact: true }).fill("2023-01-07");
  next = page.waitForResponse((response) => response.url().includes("/erp/dashboard/analytics?") && response.url().includes("from=2023-01-01") && response.status() === 200);
  await page.getByRole("button", { name: "Aplicar", exact: true }).click(); await next;
  await page.locator('[data-kpi="billed"]').filter({ hasText: "0,00" }).waitFor();
  assert.ok(!(await page.locator('[data-kpi="openReceivables"]').innerText()).includes("R$ 0,00"));
  await page.getByLabel("Período", { exact: true }).selectOption("month");
  next = page.waitForResponse((response) => response.url().includes("/erp/dashboard/analytics?") && response.url().includes(`from=${fixture.first}`) && response.status() === 200);
  await page.getByRole("button", { name: "Aplicar", exact: true }).click(); await next;
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29.450,00" }).waitFor();
  pass("browser: historical periods do not disguise current balances as period-filtered metrics");

  await page.getByRole("button", { name: "Personalizar", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Personalizar dashboard", exact: true });
  await dialog.getByRole("checkbox", { name: "Agenda financeira", exact: true }).uncheck();
  await dialog.getByRole("button", { name: "Mover para cima · Composição das despesas", exact: true }).click();
  await dialog.getByRole("button", { name: "Concluir", exact: true }).click();
  assert.equal(await page.locator('[data-widget="agenda"]').count(), 0);
  await page.reload();
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29.450,00" }).waitFor();
  assert.equal(await page.locator('[data-widget="agenda"]').count(), 0);
  pass("browser: personal widget visibility/order survives reload");

  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar análise", exact: true }).click();
  const download = await downloadEvent; const stream = await download.createReadStream(); const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const csv = Buffer.concat(chunks).toString("utf8");
  assert.ok(csv.includes(workspaceId)); assert.ok(csv.includes("29450.00")); assert.ok(csv.includes("current_snapshot")); assert.ok(csv.includes(fixture.first));
  pass("browser: exported analysis contains the actual filters, company, KPI values and current snapshot");

  await page.route("**/api/erp/dashboard/analytics?**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) }), { times: 1 });
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Não foi possível carregar a análise" }).waitFor();
  assert.equal(await page.locator("[data-kpi]").count(), 0);
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29.450,00" }).waitFor();
  pass("browser: an API failure clears stale amounts and retry restores the analysis");

  const other = (await request("/workspaces", { method: "POST", body: { name: "Independent Company" } })).payload.workspace.id;
  const url = new URL(page.url()); url.searchParams.set("workspaceId", other);
  await page.goto(url.href);
  await page.locator('[data-kpi="billed"]').filter({ hasText: "0,00" }).waitFor();
  assert.equal(await page.locator('[data-widget="agenda"]').count(), 1);
  url.searchParams.set("workspaceId", workspaceId); await page.goto(url.href);
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29.450,00" }).waitFor();
  assert.equal(await page.locator('[data-widget="agenda"]').count(), 0);
  pass("browser: company switching isolates analytics and personal layouts");

  const restricted = await context.newPage();
  let financialRequests = 0;
  restricted.on("request", (outgoing) => { if (outgoing.url().includes("/erp/dashboard/analytics")) financialRequests++; });
  const restrictedApps = (await request(`/workspaces/${workspaceId}/apps`)).payload;
  restrictedApps.context.permissions = restrictedApps.context.permissions.filter((key) => key !== "erp.view_financial_reports");
  await restricted.route("**/api/workspaces/*/apps", (route) => route.fulfill({ status: 200, json: restrictedApps }));
  await restricted.goto(url.href);
  await restricted.getByRole("heading", { name: "Acesso à análise financeira necessário", exact: true }).waitFor();
  assert.equal(financialRequests, 0); assert.equal(await restricted.locator("[data-kpi]").count(), 0);
  await restricted.close();
  pass("browser: restricted users see the permission state without requesting financial analytics");

  await page.evaluate(() => { localStorage.setItem("scalyns.locale", "en"); window.dispatchEvent(new StorageEvent("storage", { key: "scalyns.locale", newValue: "en" })); });
  await page.getByRole("heading", { name: "Business dashboard", exact: true }).waitFor();
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29,450.00" }).waitFor();
  await page.evaluate(() => { localStorage.setItem("scalyns.locale", "pt-BR"); window.dispatchEvent(new StorageEvent("storage", { key: "scalyns.locale", newValue: "pt-BR" })); });
  await page.locator('[data-kpi="billed"]').filter({ hasText: "29.450,00" }).waitFor();
  pass("browser: the analysis exposes translated labels and locale-aware amounts");

  await page.setViewportSize({ width: 320, height: 740 });
  await page.locator("#scalyns-main").evaluate((element) => { element.scrollTop = 0; });
  if (process.env.SCALYNS_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.SCALYNS_SCREENSHOT_DIR, "erp-dashboard-v1.8.0-mobile-dark.png") });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  assert.ok(await page.locator("#scalyns-main").evaluate((element) => element.scrollWidth <= element.clientWidth + 1), "dashboard must not scroll horizontally at 320px");
  await page.getByRole("button", { name: "Personalizar", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Personalizar dashboard", exact: true });
  assert.ok(await dialog.evaluate((element) => element.getBoundingClientRect().width <= window.innerWidth));
  await page.keyboard.press("Escape");
  await page.locator("#scalyns-main").evaluate((element) => { element.scrollTop = 0; });
  if (process.env.SCALYNS_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.SCALYNS_SCREENSHOT_DIR, "erp-dashboard-v1.8.0-mobile-dark.png") });
  await page.setViewportSize({ width: 1440, height: 960 });
  pass("browser: dashboard and customization are contained at 320px with keyboard dismissal");
}
