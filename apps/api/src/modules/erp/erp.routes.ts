import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import type { RequestContext } from "../../shared/http/context.js";
import { getErpDashboardAnalytics, getErpDashboardDetails } from "./erp.dashboard.repository.js";
import { erpDashboardDetailsSchema, erpDashboardQuerySchema } from "./erp.dashboard.validators.js";
import { acceptQuote, archiveCustomer, archiveExpense, archiveExpenseCategory, archiveItem, archiveItemCategory, archiveVendor, cancelExpense, cancelOrder, cancelQuote, checkSkuAvailability, confirmOrder, convertQuoteToOrder, createCustomer, createExpense, createExpenseCategory, createInventoryMovement, createInvoice, createItem, createItemCategory, createOrder, createQuote, createVendor, deleteInvoice, deleteOrder, deleteQuote, fulfillOrder, getCustomer, getErpDashboard, getErpReport, getErpReportCsv, getErpSettings, getExpense, getInvoice, getItem, getItemCategory, getNextSku, getOrder, getQuote, getVendor, issueInvoice, listCustomers, listExpenseCategories, listExpenses, listInventory, listInvoices, listItemCategories, listItems, listOrders, listQuotes, listVendors, payExpense, recordPayment, rejectQuote, sendQuote, updateCustomer, updateErpSettings, updateExpense, updateExpenseCategory, updateInvoice, updateItem, updateItemCategory, updateOrder, updateQuote, updateVendor, voidInvoice, voidPayment } from "./erp.service.js";
import { cancelExpenseSchema, checkSkuQuerySchema, createCustomerSchema, createExpenseCategorySchema, createExpenseSchema, createInventoryMovementSchema, createInvoiceSchema, createItemCategorySchema, createItemSchema, createOrderSchema, createQuoteSchema, createVendorSchema, erpReportQuerySchema, listCustomersQuerySchema, listExpensesQuerySchema, listInventoryQuerySchema, listInvoicesQuerySchema, listItemsQuerySchema, listOrdersQuerySchema, listQuotesQuerySchema, listVendorsQuerySchema, nextSkuQuerySchema, payExpenseSchema, recordPaymentSchema, rejectQuoteSchema, updateCustomerSchema, updateErpSettingsSchema, updateExpenseCategorySchema, updateExpenseSchema, updateInvoiceSchema, updateItemCategorySchema, updateItemSchema, updateOrderSchema, updateQuoteSchema, updateVendorSchema, voidInvoiceSchema } from "./erp.validators.js";

export function registerErpRoutes(router: Router): void {
  router.add("GET", "/erp/dashboard/analytics", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    await requirePermission(context, "erp.view_financial_reports");
    const query = erpDashboardQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { dashboard: await getErpDashboardAnalytics(context.db, context.workspace!.id, query) };
  });

  router.add("GET", "/erp/dashboard/details", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    await requirePermission(context, "erp.view_financial_reports");
    const query = erpDashboardDetailsSchema.parse(Object.fromEntries(context.url.searchParams));
    return getErpDashboardDetails(context.db, context.workspace!.id, query);
  });

  router.add("GET", "/erp/dashboard", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return getErpDashboard(context.db, actor(context));
  });

  router.add("GET", "/erp/reports", async (context) => {
    await requirePermission(context, "erp.view_financial_reports");
    const query = erpReportQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return getErpReport(context.db, query, actor(context));
  });

  router.add("GET", "/erp/reports.csv", async (context) => {
    await requirePermission(context, "erp.view_financial_reports");
    const query = erpReportQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    const csv = await getErpReportCsv(context.db, query, actor(context));
    context.response.setHeader("content-type", "text/csv; charset=utf-8");
    context.response.setHeader("content-disposition", `attachment; filename="erp-${query.report}-${new Date().toISOString().slice(0, 10)}.csv"`);
    context.response.end(csv);
  });

  router.add("GET", "/erp/settings", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { settings: await getErpSettings(context.db, actor(context)) };
  });

  router.add("PATCH", "/erp/settings", async (context) => {
    await requirePermission(context, "erp.manage_settings");
    const input = updateErpSettingsSchema.parse(await readJson(context.request));
    return { settings: await updateErpSettings(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/expense-categories", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return listExpenseCategories(context.db, { search: context.url.searchParams.get("search") ?? undefined }, actor(context));
  });

  router.add("POST", "/erp/expense-categories", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    const input = createExpenseCategorySchema.parse(await readJson(context.request));
    return { category: await createExpenseCategory(context.db, input, actor(context)) };
  });

  router.add("PATCH", "/erp/expense-categories/:id", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    const input = updateExpenseCategorySchema.parse(await readJson(context.request));
    return { category: await updateExpenseCategory(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/expense-categories/:id", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    await archiveExpenseCategory(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("GET", "/erp/expenses", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listExpensesQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listExpenses(context.db, filters, actor(context));
  });

  router.add("POST", "/erp/expenses", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    const input = createExpenseSchema.parse(await readJson(context.request));
    return { expense: await createExpense(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/expenses/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { expense: await getExpense(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/expenses/:id", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    const input = updateExpenseSchema.parse(await readJson(context.request));
    return { expense: await updateExpense(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/expenses/:id", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    await archiveExpense(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("POST", "/erp/expenses/:id/pay", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    const input = payExpenseSchema.parse(await readJson(context.request));
    return { expense: await payExpense(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("POST", "/erp/expenses/:id/cancel", async (context) => {
    await requirePermission(context, "erp.manage_expenses");
    const input = cancelExpenseSchema.parse(await readJson(context.request));
    return { expense: await cancelExpense(context.db, context.params.id!, input.reason, actor(context)) };
  });

  router.add("GET", "/erp/customers", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listCustomersQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listCustomers(context.db, filters, actor(context));
  });

  router.add("POST", "/erp/customers", async (context) => {
    await requirePermission(context, "erp.manage_customers");
    const input = createCustomerSchema.parse(await readJson(context.request));
    return { customer: await createCustomer(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/customers/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { customer: await getCustomer(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/customers/:id", async (context) => {
    await requirePermission(context, "erp.manage_customers");
    const input = updateCustomerSchema.parse(await readJson(context.request));
    return { customer: await updateCustomer(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/customers/:id", async (context) => {
    await requirePermission(context, "erp.manage_customers");
    await archiveCustomer(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("GET", "/erp/vendors", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listVendorsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listVendors(context.db, filters, actor(context));
  });

  router.add("POST", "/erp/vendors", async (context) => {
    await requirePermission(context, "erp.manage_vendors");
    const input = createVendorSchema.parse(await readJson(context.request));
    return { vendor: await createVendor(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/vendors/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { vendor: await getVendor(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/vendors/:id", async (context) => {
    await requirePermission(context, "erp.manage_vendors");
    const input = updateVendorSchema.parse(await readJson(context.request));
    return { vendor: await updateVendor(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/vendors/:id", async (context) => {
    await requirePermission(context, "erp.manage_vendors");
    await archiveVendor(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("GET", "/erp/items", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listItemsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listItems(context.db, filters, actor(context));
  });

  router.add("GET", "/erp/items/next-sku", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const query = nextSkuQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return getNextSku(context.db, query, actor(context));
  });

  router.add("GET", "/erp/inventory", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listInventoryQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listInventory(context.db, filters, actor(context));
  });

  router.add("POST", "/erp/inventory/movements", async (context) => {
    await requirePermission(context, "erp.manage_inventory");
    const input = createInventoryMovementSchema.parse(await readJson(context.request));
    return { movement: await createInventoryMovement(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/orders", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listOrdersQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listOrders(context.db, filters, actor(context));
  });

  router.add("POST", "/erp/orders", async (context) => {
    await requirePermission(context, "erp.create_order");
    const input = createOrderSchema.parse(await readJson(context.request));
    return { order: await createOrder(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/orders/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { order: await getOrder(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/orders/:id", async (context) => {
    await requirePermission(context, "erp.edit_order");
    const input = updateOrderSchema.parse(await readJson(context.request));
    return { order: await updateOrder(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/orders/:id", async (context) => {
    await requirePermission(context, "erp.edit_order");
    await deleteOrder(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("POST", "/erp/orders/:id/confirm", async (context) => {
    await requirePermission(context, "erp.edit_order");
    return { order: await confirmOrder(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/erp/orders/:id/fulfill", async (context) => {
    await requirePermission(context, "erp.edit_order");
    return { order: await fulfillOrder(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/erp/orders/:id/cancel", async (context) => {
    await requirePermission(context, "erp.edit_order");
    return { order: await cancelOrder(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/erp/quotes/:id/convert-to-order", async (context) => {
    await requirePermission(context, "erp.approve_quote");
    return { order: await convertQuoteToOrder(context.db, context.params.id!, actor(context)) };
  });

  router.add("GET", "/erp/invoices", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listInvoicesQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listInvoices(context.db, filters, actor(context));
  });

  router.add("POST", "/erp/invoices", async (context) => {
    await requirePermission(context, "erp.create_invoice");
    const input = createInvoiceSchema.parse(await readJson(context.request));
    return { invoice: await createInvoice(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/invoices/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { invoice: await getInvoice(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/invoices/:id", async (context) => {
    await requirePermission(context, "erp.edit_order");
    const input = updateInvoiceSchema.parse(await readJson(context.request));
    return { invoice: await updateInvoice(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/invoices/:id", async (context) => {
    await requirePermission(context, "erp.edit_order");
    await deleteInvoice(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("POST", "/erp/invoices/:id/issue", async (context) => {
    await requirePermission(context, "erp.issue_invoice");
    return { invoice: await issueInvoice(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/erp/invoices/:id/void", async (context) => {
    await requirePermission(context, "erp.void_invoice");
    const input = voidInvoiceSchema.parse(await readJson(context.request));
    return { invoice: await voidInvoice(context.db, context.params.id!, input.reason, actor(context)) };
  });

  router.add("POST", "/erp/invoices/:id/payments", async (context) => {
    await requirePermission(context, "erp.record_payment");
    const input = recordPaymentSchema.parse(await readJson(context.request));
    return { invoice: await recordPayment(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("POST", "/erp/payments/:id/void", async (context) => {
    await requirePermission(context, "erp.record_payment");
    return { invoice: await voidPayment(context.db, context.params.id!, actor(context)) };
  });

  router.add("GET", "/erp/quotes", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const filters = listQuotesQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return listQuotes(context.db, filters, actor(context));
  });

  router.add("POST", "/erp/quotes", async (context) => {
    await requirePermission(context, "erp.create_quote");
    const input = createQuoteSchema.parse(await readJson(context.request));
    return { quote: await createQuote(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/quotes/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { quote: await getQuote(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/quotes/:id", async (context) => {
    await requirePermission(context, "erp.edit_quote");
    const input = updateQuoteSchema.parse(await readJson(context.request));
    return { quote: await updateQuote(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/quotes/:id", async (context) => {
    await requirePermission(context, "erp.edit_quote");
    await deleteQuote(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("POST", "/erp/quotes/:id/send", async (context) => {
    await requirePermission(context, "erp.edit_quote");
    return { quote: await sendQuote(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/erp/quotes/:id/accept", async (context) => {
    await requirePermission(context, "erp.approve_quote");
    return { quote: await acceptQuote(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/erp/quotes/:id/reject", async (context) => {
    await requirePermission(context, "erp.edit_quote");
    const input = rejectQuoteSchema.parse(await readJson(context.request));
    return { quote: await rejectQuote(context.db, context.params.id!, input.reason, actor(context)) };
  });

  router.add("POST", "/erp/quotes/:id/cancel", async (context) => {
    await requirePermission(context, "erp.edit_quote");
    return { quote: await cancelQuote(context.db, context.params.id!, actor(context)) };
  });

  router.add("GET", "/erp/item-categories", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return listItemCategories(context.db, { search: context.url.searchParams.get("search") ?? undefined }, actor(context));
  });

  router.add("POST", "/erp/item-categories", async (context) => {
    await requirePermission(context, "erp.manage_items");
    const input = createItemCategorySchema.parse(await readJson(context.request));
    return { category: await createItemCategory(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/item-categories/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { category: await getItemCategory(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/item-categories/:id", async (context) => {
    await requirePermission(context, "erp.manage_items");
    const input = updateItemCategorySchema.parse(await readJson(context.request));
    return { category: await updateItemCategory(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/item-categories/:id", async (context) => {
    await requirePermission(context, "erp.manage_items");
    await archiveItemCategory(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("GET", "/v1/itens/verificar-sku", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    const query = checkSkuQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return checkSkuAvailability(context.db, query, actor(context));
  });

  router.add("POST", "/erp/items", async (context) => {
    await requirePermission(context, "erp.manage_items");
    const input = createItemSchema.parse(await readJson(context.request));
    return { item: await createItem(context.db, input, actor(context)) };
  });

  router.add("GET", "/erp/items/:id", async (context) => {
    await requirePermission(context, "erp.view.workspace");
    return { item: await getItem(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/erp/items/:id", async (context) => {
    await requirePermission(context, "erp.manage_items");
    const input = updateItemSchema.parse(await readJson(context.request));
    return { item: await updateItem(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/erp/items/:id", async (context) => {
    await requirePermission(context, "erp.manage_items");
    await archiveItem(context.db, context.params.id!, actor(context));
    return { ok: true };
  });
}

function actor(context: RequestContext) {
  return { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
}
