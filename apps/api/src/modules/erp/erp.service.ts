import { badRequest, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { escapeCsv } from "../../shared/csv.js";
import type { CreateCustomerInput, CreateExpenseInput, CreateInvoiceInput, CreateItemInput, CreateOrderInput, CreateQuoteInput, CreateVendorInput, ErpReportQuery, ListCustomersQuery, ListExpensesQuery, ListInvoicesQuery, ListItemsQuery, ListOrdersQuery, ListQuotesQuery, ListVendorsQuery, PayExpenseInput, QuoteLineItemInput, RecordPaymentInput, UpdateCustomerInput, UpdateErpSettingsInput, UpdateExpenseInput, UpdateInvoiceInput, UpdateItemInput, UpdateOrderInput, UpdateQuoteInput, UpdateVendorInput } from "./erp.validators.js";
import {
  archiveItemCategoryRecord,
  archiveItemRecord,
  archiveOrderRecord,
  archiveQuoteRecord,
  archiveVendorRecord,
  archiveCustomerRecord,
  archiveExpenseCategoryRecord,
  archiveExpenseRecord,
  countCustomers,
  countCustomersByStatus,
  countExpenses,
  countExpensesByStatus,
  countInvoices,
  countInventoryItems,
  countItems,
  countItemsByType,
  countOrders,
  countQuotes,
  countVendors,
  countVendorsByStatus,
  createCustomerRecord,
  createExpenseCategoryRecord,
  createExpenseRecord,
  createItemCategoryRecord,
  createItemRecord,
  createMovementRecord,
  createVendorRecord,
  deleteOrderItemRecords,
  deleteQuoteItemRecords,
  findCustomerById,
  findCustomers,
  findExpenseById,
  findExpenseCategories,
  findExpenseCategoryById,
  findExpenses,
  findInventoryItems,
  findInvoiceById,
  findInvoices,
  findItemBySku,
  findItemById,
  findItemCategories,
  findItemCategoryById,
  findItems,
  findOrderById,
  findPaymentById,
  findOrders,
  findQuoteById,
  findQuotes,
  findRecentMovements,
  findVendorById,
  findVendors,
  getHighestSkuSequence,
  getErpDashboardMetrics,
  getErpReportRows,
  getOrCreateErpSettings,
  getInventoryBalance,
  getInvoiceNumberSequence,
  getOrderNumberSequence,
  getQuoteNumberSequence,
  insertInvoiceItemRecords,
  insertInvoiceRecord,
  insertOrderItemRecords,
  insertOrderRecord,
  insertPaymentRecord,
  insertQuoteItemRecords,
  insertQuoteRecord,
  sumRecordedPaymentsForInvoice,
  updateCustomerRecord,
  updateErpSettingsRecord,
  updateExpenseCategoryRecord,
  updateExpensePaymentRecord,
  updateExpenseRecord,
  updateInvoiceRecord,
  updateItemCategoryRecord,
  updateItemRecord,
  updateOrderRecord,
  updateQuoteRecord,
  updateVendorRecord,
  upsertInventoryBalance,
  cancelExpenseRecord,
  voidPaymentRecord,
} from "./erp.repository.js";
import type { db } from "@scalyns/db";

type Actor = { membershipId: string; userId: string; workspaceId: string };

export async function getErpSettings(database: typeof db, actor: Actor) {
  return getOrCreateErpSettings(database, actor.workspaceId);
}

export async function updateErpSettings(database: typeof db, input: UpdateErpSettingsInput, actor: Actor) {
  const settings = await updateErpSettingsRecord(database, actor.workspaceId, input);
  await createAuditLog(database, {
    action: "erp.settings.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: settings.id,
    resourceType: "erp_settings",
    workspaceId: actor.workspaceId,
  });
  return settings;
}

export async function getErpDashboard(database: typeof db, actor: Actor) {
  return { dashboard: await getErpDashboardMetrics(database, actor.workspaceId) };
}

const reportColumns: Record<ErpReportQuery["report"], string[]> = {
  expenses: ["description", "vendor", "category", "amount", "balanceDue", "dueDate", "status"],
  inventory: ["sku", "item", "quantity", "reorderPoint", "costPrice", "value"],
  payables: ["description", "vendor", "category", "amount", "balanceDue", "dueDate", "status"],
  receivables: ["number", "customer", "total", "balanceDue", "dueDate", "status"],
  revenue: ["number", "customer", "date", "total", "amountPaid", "balanceDue", "status"],
  sales_by_customer: ["customer", "invoices", "revenue"],
  sales_by_item: ["item", "quantity", "revenue"],
};

export async function getErpReport(database: typeof db, query: ErpReportQuery, actor: Actor) {
  const rows = await getErpReportRows(database, actor.workspaceId, query);
  return { columns: reportColumns[query.report], generatedAt: new Date().toISOString(), report: query.report, rows };
}

export async function getErpReportCsv(database: typeof db, query: ErpReportQuery, actor: Actor) {
  const report = await getErpReport(database, query, actor);
  const lines = [
    ["report", report.report],
    ["generatedAt", report.generatedAt],
    ["from", query.from ?? ""],
    ["to", query.to ?? ""],
    [],
    report.columns,
    ...report.rows.map((row) => report.columns.map((column) => row[column] ?? "")),
  ];
  return `\uFEFF${lines.map((line) => line.map(escapeCsv).join(",")).join("\n")}`;
}

export async function listExpenseCategories(database: typeof db, input: { search?: string }, actor: Actor) {
  return { categories: await findExpenseCategories(database, actor.workspaceId, input.search) };
}

export async function createExpenseCategory(database: typeof db, input: { color?: string | null; name: string }, actor: Actor) {
  const category = await createExpenseCategoryRecord(database, { ...input, workspaceId: actor.workspaceId });
  await createAuditLog(database, { action: "erp.expense_category.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: category.id, resourceType: "erp_expense_category", workspaceId: actor.workspaceId });
  return category;
}

export async function updateExpenseCategory(database: typeof db, categoryId: string, input: { color?: string | null; name?: string }, actor: Actor) {
  const existing = await findExpenseCategoryById(database, actor.workspaceId, categoryId);
  if (!existing) throw notFound("expense_category_not_found");
  const category = await updateExpenseCategoryRecord(database, categoryId, actor.workspaceId, input);
  if (!category) throw notFound("expense_category_not_found");
  await createAuditLog(database, { action: "erp.expense_category.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: category.id, resourceType: "erp_expense_category", workspaceId: actor.workspaceId });
  return category;
}

export async function archiveExpenseCategory(database: typeof db, categoryId: string, actor: Actor) {
  const existing = await findExpenseCategoryById(database, actor.workspaceId, categoryId);
  if (!existing) throw notFound("expense_category_not_found");
  await archiveExpenseCategoryRecord(database, categoryId, actor.workspaceId);
  await createAuditLog(database, { action: "erp.expense_category.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: categoryId, resourceType: "erp_expense_category", workspaceId: actor.workspaceId });
}

export async function listExpenses(database: typeof db, filters: ListExpensesQuery, actor: Actor) {
  const [expenses, total, counts] = await Promise.all([
    findExpenses(database, actor.workspaceId, filters),
    countExpenses(database, actor.workspaceId, filters),
    countExpensesByStatus(database, actor.workspaceId),
  ]);
  return { counts, expenses, limit: filters.limit, page: filters.page, total };
}

export async function getExpense(database: typeof db, expenseId: string, actor: Actor) {
  const expense = await findExpenseById(database, actor.workspaceId, expenseId);
  if (!expense) throw notFound("expense_not_found");
  return expense;
}

export async function createExpense(database: typeof db, input: CreateExpenseInput, actor: Actor) {
  const vendor = input.vendorId ? await findVendorById(database, actor.workspaceId, input.vendorId) : null;
  if (input.vendorId && !vendor) throw notFound("vendor_not_found");
  const category = input.categoryId ? await findExpenseCategoryById(database, actor.workspaceId, input.categoryId) : null;
  if (input.categoryId && !category) throw notFound("expense_category_not_found");
  const expense = await createExpenseRecord(database, { ...input, categoryName: category?.name ?? null, createdByMembershipId: actor.membershipId, vendorName: vendor?.displayName ?? null, workspaceId: actor.workspaceId });
  await createAuditLog(database, { action: "erp.expense.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expense.id, resourceType: "erp_expense", workspaceId: actor.workspaceId });
  return expense;
}

export async function updateExpense(database: typeof db, expenseId: string, input: UpdateExpenseInput, actor: Actor) {
  const existing = await findExpenseById(database, actor.workspaceId, expenseId);
  if (!existing) throw notFound("expense_not_found");
  if (["paid", "canceled"].includes(existing.status)) throw badRequest("expense_not_editable");
  const vendor = input.vendorId ? await findVendorById(database, actor.workspaceId, input.vendorId) : null;
  if (input.vendorId && !vendor) throw notFound("vendor_not_found");
  const category = input.categoryId ? await findExpenseCategoryById(database, actor.workspaceId, input.categoryId) : null;
  if (input.categoryId && !category) throw notFound("expense_category_not_found");
  const expense = await updateExpenseRecord(database, expenseId, actor.workspaceId, { ...input, categoryName: input.categoryId !== undefined ? category?.name ?? null : undefined, vendorName: input.vendorId !== undefined ? vendor?.displayName ?? null : undefined });
  if (!expense) throw notFound("expense_not_found");
  await createAuditLog(database, { action: "erp.expense.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expense.id, resourceType: "erp_expense", workspaceId: actor.workspaceId });
  return expense;
}

export async function archiveExpense(database: typeof db, expenseId: string, actor: Actor) {
  const existing = await findExpenseById(database, actor.workspaceId, expenseId);
  if (!existing) throw notFound("expense_not_found");
  if (["paid", "partially_paid"].includes(existing.status)) throw badRequest("paid_expenses_cannot_be_deleted");
  await archiveExpenseRecord(database, expenseId, actor.workspaceId);
  await createAuditLog(database, { action: "erp.expense.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expenseId, resourceType: "erp_expense", workspaceId: actor.workspaceId });
}

export async function payExpense(database: typeof db, expenseId: string, input: PayExpenseInput, actor: Actor) {
  const existing = await findExpenseById(database, actor.workspaceId, expenseId);
  if (!existing) throw notFound("expense_not_found");
  if (["paid", "canceled"].includes(existing.status)) throw badRequest("expense_not_payable");
  if (Number(input.amount) > Number(existing.balanceDue)) throw badRequest("amount_exceeds_balance");
  const amountPaid = Number(existing.amountPaid) + input.amount;
  const balanceDue = Number(existing.balanceDue) - input.amount;
  const status = balanceDue <= 0 ? "paid" : "partially_paid";
  const expense = await updateExpensePaymentRecord(database, expenseId, actor.workspaceId, { amountPaid: amountPaid.toFixed(2), balanceDue: balanceDue.toFixed(2), paidAt: input.paidAt ? new Date(input.paidAt) : new Date(), paymentMethod: input.paymentMethod, referenceNumber: input.referenceNumber || existing.referenceNumber, status });
  await createAuditLog(database, { action: "erp.expense.pay", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expenseId, resourceType: "erp_expense", workspaceId: actor.workspaceId });
  return expense;
}

export async function cancelExpense(database: typeof db, expenseId: string, reason: string, actor: Actor) {
  const existing = await findExpenseById(database, actor.workspaceId, expenseId);
  if (!existing) throw notFound("expense_not_found");
  if (existing.status === "paid") throw badRequest("paid_expenses_cannot_be_canceled");
  const expense = await cancelExpenseRecord(database, expenseId, actor.workspaceId, reason);
  await createAuditLog(database, { action: "erp.expense.cancel", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expenseId, resourceType: "erp_expense", workspaceId: actor.workspaceId });
  return expense;
}

export async function listCustomers(
  database: typeof db,
  filters: ListCustomersQuery,
  actor: Actor,
) {
  const [customers, total, counts] = await Promise.all([
    findCustomers(database, actor.workspaceId, filters),
    countCustomers(database, actor.workspaceId, filters),
    countCustomersByStatus(database, actor.workspaceId),
  ]);

  return { customers, total, limit: filters.limit, page: filters.page, counts };
}

export async function getCustomer(
  database: typeof db,
  customerId: string,
  actor: Actor,
) {
  const customer = await findCustomerById(database, actor.workspaceId, customerId);
  if (!customer) throw notFound("customer_not_found");
  return customer;
}

export async function createCustomer(
  database: typeof db,
  input: CreateCustomerInput,
  actor: Actor,
) {
  const customer = await createCustomerRecord(database, {
    ...input,
    workspaceId: actor.workspaceId,
    ownerMembershipId: actor.membershipId,
  });

  await createAuditLog(database, {
    action: "erp.customer.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: customer.id,
    resourceType: "erp_customer",
    workspaceId: actor.workspaceId,
  });

  return customer;
}

export async function updateCustomer(
  database: typeof db,
  customerId: string,
  input: UpdateCustomerInput,
  actor: Actor,
) {
  const existing = await findCustomerById(database, actor.workspaceId, customerId);
  if (!existing) throw notFound("customer_not_found");

  const customer = await updateCustomerRecord(database, customerId, actor.workspaceId, input);
  if (!customer) throw notFound("customer_not_found");

  await createAuditLog(database, {
    action: "erp.customer.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: customer.id,
    resourceType: "erp_customer",
    workspaceId: actor.workspaceId,
  });

  return customer;
}

export async function archiveCustomer(
  database: typeof db,
  customerId: string,
  actor: Actor,
) {
  const existing = await findCustomerById(database, actor.workspaceId, customerId);
  if (!existing) throw notFound("customer_not_found");

  await archiveCustomerRecord(database, customerId, actor.workspaceId);

  await createAuditLog(database, {
    action: "erp.customer.archive",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: customerId,
    resourceType: "erp_customer",
    workspaceId: actor.workspaceId,
  });
}

export async function listVendors(database: typeof db, filters: ListVendorsQuery, actor: Actor) {
  const [vendors, total, counts] = await Promise.all([
    findVendors(database, actor.workspaceId, filters),
    countVendors(database, actor.workspaceId, filters),
    countVendorsByStatus(database, actor.workspaceId),
  ]);

  return { vendors, total, limit: filters.limit, page: filters.page, counts };
}

export async function getVendor(database: typeof db, vendorId: string, actor: Actor) {
  const vendor = await findVendorById(database, actor.workspaceId, vendorId);
  if (!vendor) throw notFound("vendor_not_found");
  return vendor;
}

export async function createVendor(database: typeof db, input: CreateVendorInput, actor: Actor) {
  const vendor = await createVendorRecord(database, { ...input, workspaceId: actor.workspaceId, ownerMembershipId: actor.membershipId });

  await createAuditLog(database, {
    action: "erp.vendor.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: vendor.id,
    resourceType: "erp_vendor",
    workspaceId: actor.workspaceId,
  });

  return vendor;
}

export async function updateVendor(database: typeof db, vendorId: string, input: UpdateVendorInput, actor: Actor) {
  const existing = await findVendorById(database, actor.workspaceId, vendorId);
  if (!existing) throw notFound("vendor_not_found");

  const vendor = await updateVendorRecord(database, vendorId, actor.workspaceId, input);
  if (!vendor) throw notFound("vendor_not_found");

  await createAuditLog(database, {
    action: "erp.vendor.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: vendor.id,
    resourceType: "erp_vendor",
    workspaceId: actor.workspaceId,
  });

  return vendor;
}

export async function archiveVendor(database: typeof db, vendorId: string, actor: Actor) {
  const existing = await findVendorById(database, actor.workspaceId, vendorId);
  if (!existing) throw notFound("vendor_not_found");

  await archiveVendorRecord(database, vendorId, actor.workspaceId);

  await createAuditLog(database, {
    action: "erp.vendor.archive",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: vendorId,
    resourceType: "erp_vendor",
    workspaceId: actor.workspaceId,
  });
}

export async function listItems(database: typeof db, filters: ListItemsQuery, actor: Actor) {
  const [items, total, counts] = await Promise.all([
    findItems(database, actor.workspaceId, filters),
    countItems(database, actor.workspaceId, filters),
    countItemsByType(database, actor.workspaceId),
  ]);
  return { items, total, limit: filters.limit, page: filters.page, counts };
}

export async function listInventory(database: typeof db, filters: { search?: string; page: number; limit: number }, actor: Actor) {
  const [items, total, recentMovements] = await Promise.all([
    findInventoryItems(database, actor.workspaceId, filters),
    countInventoryItems(database, actor.workspaceId, filters),
    findRecentMovements(database, actor.workspaceId, 10),
  ]);
  return { items, total, limit: filters.limit, page: filters.page, recentMovements };
}

export async function createInventoryMovement(database: typeof db, input: { itemId: string; type: "in" | "out" | "adjustment"; quantity: number; notes?: string | null }, actor: Actor) {
  const currentBalance = await getInventoryBalance(database, actor.workspaceId, input.itemId);
  let balanceAfter: number;

  if (input.type === "in") balanceAfter = currentBalance + input.quantity;
  else if (input.type === "out") {
    if (currentBalance < input.quantity) throw badRequest("insufficient_stock");
    balanceAfter = currentBalance - input.quantity;
  } else balanceAfter = input.quantity;

  const movement = await createMovementRecord(database, {
    workspaceId: actor.workspaceId,
    itemId: input.itemId,
    type: input.type,
    quantity: input.quantity,
    balanceBefore: currentBalance,
    balanceAfter,
    notes: input.notes,
    createdByMembershipId: actor.membershipId,
  });

  await upsertInventoryBalance(database, actor.workspaceId, input.itemId, balanceAfter);

  await createAuditLog(database, {
    action: "erp.inventory.movement",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: movement.id,
    resourceType: "erp_inventory_movement",
    workspaceId: actor.workspaceId,
  });

  return movement;
}

export async function listItemCategories(database: typeof db, input: { search?: string }, actor: Actor) {
  return { categories: await findItemCategories(database, actor.workspaceId, input.search) };
}

export async function getItemCategory(database: typeof db, categoryId: string, actor: Actor) {
  const category = await findItemCategoryById(database, actor.workspaceId, categoryId);
  if (!category) throw notFound("item_category_not_found");
  return category;
}

export async function createItemCategory(database: typeof db, input: { name: string; color?: string | null }, actor: Actor) {
  const category = await createItemCategoryRecord(database, { ...input, workspaceId: actor.workspaceId });
  await createAuditLog(database, {
    action: "erp.item_category.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: category.id,
    resourceType: "erp_item_category",
    workspaceId: actor.workspaceId,
  });
  return category;
}

export async function updateItemCategory(database: typeof db, categoryId: string, input: { name?: string; color?: string | null }, actor: Actor) {
  const existing = await findItemCategoryById(database, actor.workspaceId, categoryId);
  if (!existing) throw notFound("item_category_not_found");
  const category = await updateItemCategoryRecord(database, categoryId, actor.workspaceId, input);
  if (!category) throw notFound("item_category_not_found");
  await createAuditLog(database, {
    action: "erp.item_category.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: category.id,
    resourceType: "erp_item_category",
    workspaceId: actor.workspaceId,
  });
  return category;
}

export async function archiveItemCategory(database: typeof db, categoryId: string, actor: Actor) {
  const existing = await findItemCategoryById(database, actor.workspaceId, categoryId);
  if (!existing) throw notFound("item_category_not_found");
  await archiveItemCategoryRecord(database, categoryId, actor.workspaceId);
  await createAuditLog(database, {
    action: "erp.item_category.archive",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: categoryId,
    resourceType: "erp_item_category",
    workspaceId: actor.workspaceId,
  });
}

export async function getItem(database: typeof db, itemId: string, actor: Actor) {
  const item = await findItemById(database, actor.workspaceId, itemId);
  if (!item) throw notFound("item_not_found");
  return item;
}

export async function createItem(database: typeof db, input: CreateItemInput, actor: Actor) {
  const sku = input.sku || await generateNextSku(database, actor.workspaceId, input.itemType);
  await assertSkuAvailable(database, actor.workspaceId, sku);
  const item = await createItemRecord(database, { ...input, sku, workspaceId: actor.workspaceId });
  await createAuditLog(database, {
    action: "erp.item.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: item.id,
    resourceType: "erp_item",
    workspaceId: actor.workspaceId,
  });
  return item;
}

export async function updateItem(database: typeof db, itemId: string, input: UpdateItemInput, actor: Actor) {
  const existing = await findItemById(database, actor.workspaceId, itemId);
  if (!existing) throw notFound("item_not_found");
  const nextType = input.itemType ?? existing.itemType as "product" | "service";
  const sku = input.sku !== undefined ? input.sku || await generateNextSku(database, actor.workspaceId, nextType) : undefined;
  if (sku) await assertSkuAvailable(database, actor.workspaceId, sku, itemId);
  const item = await updateItemRecord(database, itemId, actor.workspaceId, { ...input, sku });
  if (!item) throw notFound("item_not_found");
  await createAuditLog(database, {
    action: "erp.item.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: item.id,
    resourceType: "erp_item",
    workspaceId: actor.workspaceId,
  });
  return item;
}

export async function archiveItem(database: typeof db, itemId: string, actor: Actor) {
  const existing = await findItemById(database, actor.workspaceId, itemId);
  if (!existing) throw notFound("item_not_found");
  await archiveItemRecord(database, itemId, actor.workspaceId);
  await createAuditLog(database, {
    action: "erp.item.archive",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: itemId,
    resourceType: "erp_item",
    workspaceId: actor.workspaceId,
  });
}

export async function checkSkuAvailability(database: typeof db, input: { excludeItemId?: string; sku: string }, actor: Actor) {
  const existing = await findItemBySku(database, actor.workspaceId, input.sku, input.excludeItemId);
  return {
    available: !existing,
    item: existing ? { id: existing.id, name: existing.name, sku: existing.sku } : null,
    sku: input.sku,
  };
}

export async function getNextSku(database: typeof db, input: { itemType: "product" | "service" }, actor: Actor) {
  return { sku: await generateNextSku(database, actor.workspaceId, input.itemType) };
}

async function assertSkuAvailable(database: typeof db, workspaceId: string, sku: string, excludeItemId?: string): Promise<void> {
  const existing = await findItemBySku(database, workspaceId, sku, excludeItemId);
  if (existing) throw badRequest(`sku_already_in_use:${existing.name}`);
}

async function generateNextSku(database: typeof db, workspaceId: string, itemType: "product" | "service"): Promise<string> {
  const prefix = itemType === "product" ? "P" : "S";
  const next = await getHighestSkuSequence(database, workspaceId, prefix) + 1;
  return `${prefix}-${String(next).padStart(5, "0")}`;
}

function calcSubtotal(lines: QuoteLineItemInput[]): { subtotal: string; discountTotal: string; total: string } {
  let subtotal = 0;
  let discountTotal = 0;
  for (const line of lines) {
    const rawSub = line.quantity * line.unitPrice;
    const disc = line.discountAmount || (rawSub * (line.discountPercent || 0)) / 100;
    subtotal += rawSub;
    discountTotal += disc;
  }
  return { subtotal: subtotal.toFixed(2), discountTotal: discountTotal.toFixed(2), total: (subtotal - discountTotal).toFixed(2) };
}

export async function listQuotes(database: typeof db, filters: ListQuotesQuery, actor: Actor) {
  const [quotes, total] = await Promise.all([
    findQuotes(database, actor.workspaceId, filters),
    countQuotes(database, actor.workspaceId, filters),
  ]);
  return { quotes, total, limit: filters.limit, page: filters.page };
}

export async function getQuote(database: typeof db, quoteId: string, actor: Actor) {
  const quote = await findQuoteById(database, actor.workspaceId, quoteId);
  if (!quote) throw notFound("quote_not_found");
  return quote;
}

export async function createQuote(database: typeof db, input: CreateQuoteInput, actor: Actor) {
  const customer = await findCustomerById(database, actor.workspaceId, input.customerId);
  if (!customer) throw notFound("customer_not_found");

  const seq = await getQuoteNumberSequence(database, actor.workspaceId) + 1;
  const number = `ORC-${String(seq).padStart(6, "0")}`;
  const calc = calcSubtotal(input.lines);

  const quote = await insertQuoteRecord(database, {
    workspaceId: actor.workspaceId,
    number,
    customerId: input.customerId,
    customerName: customer.displayName,
    subtotal: calc.subtotal,
    discountTotal: calc.discountTotal,
    taxTotal: "0",
    total: calc.total,
    currency: input.currency,
    notes: input.notes,
    terms: input.terms,
    createdByMembershipId: actor.membershipId,
  });

  await insertQuoteItemRecords(database, quote.id, input.lines.map((line, i) => ({
    itemId: line.itemId || null,
    lineType: line.lineType,
    name: line.name,
    description: line.description || null,
    quantity: line.quantity,
    unitPrice: line.unitPrice.toFixed(2),
    discountAmount: line.discountAmount.toFixed(2),
    discountPercent: line.discountPercent.toFixed(2),
    subtotal: (line.quantity * line.unitPrice).toFixed(2),
    total: (line.quantity * line.unitPrice - (line.discountAmount || (line.quantity * line.unitPrice * (line.discountPercent || 0)) / 100)).toFixed(2),
    sortOrder: line.sortOrder ?? i,
  })));

  await createAuditLog(database, { action: "erp.quote.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quote.id, resourceType: "erp_quote", workspaceId: actor.workspaceId });

  return findQuoteById(database, actor.workspaceId, quote.id);
}

export async function updateQuote(database: typeof db, quoteId: string, input: UpdateQuoteInput, actor: Actor) {
  const existing = await findQuoteById(database, actor.workspaceId, quoteId);
  if (!existing) throw notFound("quote_not_found");
  if (existing.status !== "draft") throw badRequest("only_draft_quotes_can_be_edited");

  const finalCustomerId = input.customerId ?? existing.customerId;
  const finalCurrency = input.currency ?? existing.currency;
  const finalNotes = input.notes ?? existing.notes ?? undefined;
  const finalTerms = input.terms ?? existing.terms ?? undefined;
  let finalSubtotal = existing.subtotal;
  let finalDiscountTotal = existing.discountTotal;
  let finalTotal = existing.total;

  if (input.lines && input.lines.length > 0) {
    const customer = finalCustomerId !== existing.customerId ? await findCustomerById(database, actor.workspaceId, finalCustomerId) : null;
    if (customer) existing.customerName = customer.displayName;

    const calc = calcSubtotal(input.lines);
    finalSubtotal = calc.subtotal;
    finalDiscountTotal = calc.discountTotal;
    finalTotal = calc.total;

    await deleteQuoteItemRecords(database, quoteId);
    await insertQuoteItemRecords(database, quoteId, input.lines.map((line: QuoteLineItemInput, i: number) => ({
      itemId: line.itemId || null,
      lineType: line.lineType,
      name: line.name,
      description: line.description || null,
      quantity: line.quantity,
      unitPrice: line.unitPrice.toFixed(2),
      discountAmount: line.discountAmount.toFixed(2),
      discountPercent: line.discountPercent.toFixed(2),
      subtotal: (line.quantity * line.unitPrice).toFixed(2),
      total: (line.quantity * line.unitPrice - (line.discountAmount || (line.quantity * line.unitPrice * (line.discountPercent || 0)) / 100)).toFixed(2),
      sortOrder: line.sortOrder ?? i,
    })));
  }

  await updateQuoteRecord(database, quoteId, actor.workspaceId, {
    status: "draft",
    customerId: finalCustomerId,
    customerName: existing.customerName,
    notes: finalNotes,
    terms: finalTerms,
    currency: finalCurrency,
    subtotal: finalSubtotal,
    discountTotal: finalDiscountTotal,
    total: finalTotal,
  });

  await createAuditLog(database, { action: "erp.quote.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quoteId, resourceType: "erp_quote", workspaceId: actor.workspaceId });

  return findQuoteById(database, actor.workspaceId, quoteId);
}

async function transitionQuote(database: typeof db, quoteId: string, status: string, actor: Actor, extra?: Record<string, unknown>) {
  const existing = await findQuoteById(database, actor.workspaceId, quoteId);
  if (!existing) throw notFound("quote_not_found");
  await updateQuoteRecord(database, quoteId, actor.workspaceId, { status, ...extra } as never);
  await createAuditLog(database, { action: `erp.quote.${status}`, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quoteId, resourceType: "erp_quote", workspaceId: actor.workspaceId });
  return findQuoteById(database, actor.workspaceId, quoteId);
}

export async function sendQuote(database: typeof db, quoteId: string, actor: Actor) {
  return transitionQuote(database, quoteId, "sent", actor, { issuedAt: new Date() });
}

export async function acceptQuote(database: typeof db, quoteId: string, actor: Actor) {
  return transitionQuote(database, quoteId, "accepted", actor, { acceptedAt: new Date() });
}

export async function rejectQuote(database: typeof db, quoteId: string, reason: string, actor: Actor) {
  return transitionQuote(database, quoteId, "rejected", actor, { rejectedAt: new Date(), rejectedReason: reason });
}

export async function cancelQuote(database: typeof db, quoteId: string, actor: Actor) {
  return transitionQuote(database, quoteId, "canceled", actor, { canceledAt: new Date() });
}

export async function listOrders(database: typeof db, filters: ListOrdersQuery, actor: Actor) {
  const [orders, total] = await Promise.all([
    findOrders(database, actor.workspaceId, filters),
    countOrders(database, actor.workspaceId, filters),
  ]);
  return { orders, total, limit: filters.limit, page: filters.page };
}

export async function getOrder(database: typeof db, orderId: string, actor: Actor) {
  const order = await findOrderById(database, actor.workspaceId, orderId);
  if (!order) throw notFound("order_not_found");
  return order;
}

export async function createOrder(database: typeof db, input: CreateOrderInput, actor: Actor) {
  const customer = await findCustomerById(database, actor.workspaceId, input.customerId);
  if (!customer) throw notFound("customer_not_found");

  const seq = await getOrderNumberSequence(database, actor.workspaceId) + 1;
  const number = `PED-${String(seq).padStart(6, "0")}`;
  const calc = calcSubtotal(input.lines);

  const order = await insertOrderRecord(database, {
    workspaceId: actor.workspaceId, number, customerId: input.customerId, customerName: customer.displayName,
    subtotal: calc.subtotal, discountTotal: calc.discountTotal, taxTotal: "0", total: calc.total,
    currency: input.currency, notes: input.notes, terms: input.terms,
    createdByMembershipId: actor.membershipId,
  });

  await insertOrderItemRecords(database, order.id, input.lines.map((line, i) => ({
    itemId: line.itemId || null, lineType: line.lineType, name: line.name, description: line.description || null,
    quantity: line.quantity, unitPrice: line.unitPrice.toFixed(2),
    discountAmount: line.discountAmount.toFixed(2), discountPercent: line.discountPercent.toFixed(2),
    subtotal: (line.quantity * line.unitPrice).toFixed(2),
    total: (line.quantity * line.unitPrice - (line.discountAmount || 0)).toFixed(2),
    sortOrder: line.sortOrder ?? i,
  })));

  await createAuditLog(database, { action: "erp.order.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: order.id, resourceType: "erp_order", workspaceId: actor.workspaceId });
  return findOrderById(database, actor.workspaceId, order.id);
}

export async function convertQuoteToOrder(database: typeof db, quoteId: string, actor: Actor) {
  const quote = await findQuoteById(database, actor.workspaceId, quoteId);
  if (!quote) throw notFound("quote_not_found");
  if (quote.status !== "accepted") throw badRequest("only_accepted_quotes_can_be_converted");

  const seq = await getOrderNumberSequence(database, actor.workspaceId) + 1;
  const number = `PED-${String(seq).padStart(6, "0")}`;

  const order = await insertOrderRecord(database, {
    workspaceId: actor.workspaceId, number, customerId: quote.customerId, customerName: quote.customerName,
    quoteId: quote.id,
    subtotal: quote.subtotal, discountTotal: quote.discountTotal, taxTotal: quote.taxTotal, total: quote.total,
    currency: quote.currency, notes: quote.notes, terms: quote.terms,
    createdByMembershipId: actor.membershipId,
  });

  await insertOrderItemRecords(database, order.id, quote.lines.map((line, i) => ({
    itemId: line.itemId || null, lineType: line.lineType, name: line.name, description: line.description || null,
    quantity: line.quantity, unitPrice: line.unitPrice,
    discountAmount: line.discountAmount, discountPercent: line.discountPercent,
    subtotal: line.subtotal, total: line.total,
    sortOrder: i,
  })));

  await updateQuoteRecord(database, quoteId, actor.workspaceId, { status: "converted" });

  await createAuditLog(database, { action: "erp.order.create_from_quote", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: order.id, resourceType: "erp_order", workspaceId: actor.workspaceId });
  return findOrderById(database, actor.workspaceId, order.id);
}

export async function updateOrder(database: typeof db, orderId: string, input: UpdateOrderInput, actor: Actor) {
  const existing = await findOrderById(database, actor.workspaceId, orderId);
  if (!existing) throw notFound("order_not_found");
  if (existing.status !== "draft") throw badRequest("only_draft_orders_can_be_edited");

  if (input.lines && input.lines.length > 0) {
    await deleteOrderItemRecords(database, orderId);
    await insertOrderItemRecords(database, orderId, input.lines.map((line, i) => ({
      itemId: line.itemId || null, lineType: line.lineType, name: line.name, description: line.description || null,
      quantity: line.quantity, unitPrice: line.unitPrice.toFixed(2),
      discountAmount: line.discountAmount.toFixed(2), discountPercent: line.discountPercent.toFixed(2),
      subtotal: (line.quantity * line.unitPrice).toFixed(2),
      total: (line.quantity * line.unitPrice - (line.discountAmount || 0)).toFixed(2),
      sortOrder: line.sortOrder ?? i,
    })));
  }

  await updateOrderRecord(database, orderId, actor.workspaceId, {
    notes: input.notes ?? existing.notes, terms: input.terms ?? existing.terms,
  });

  await createAuditLog(database, { action: "erp.order.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: orderId, resourceType: "erp_order", workspaceId: actor.workspaceId });
  return findOrderById(database, actor.workspaceId, orderId);
}

async function transitionOrder(database: typeof db, orderId: string, status: string, actor: Actor, extra?: Record<string, unknown>) {
  const existing = await findOrderById(database, actor.workspaceId, orderId);
  if (!existing) throw notFound("order_not_found");
  await updateOrderRecord(database, orderId, actor.workspaceId, { status, ...extra } as never);
  await createAuditLog(database, { action: `erp.order.${status}`, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: orderId, resourceType: "erp_order", workspaceId: actor.workspaceId });
  return findOrderById(database, actor.workspaceId, orderId);
}

export async function confirmOrder(database: typeof db, orderId: string, actor: Actor) {
  return transitionOrder(database, orderId, "confirmed", actor, { confirmedAt: new Date() });
}

export async function fulfillOrder(database: typeof db, orderId: string, actor: Actor) {
  return transitionOrder(database, orderId, "fulfilled", actor, { fulfilledAt: new Date() });
}

export async function cancelOrder(database: typeof db, orderId: string, actor: Actor) {
  return transitionOrder(database, orderId, "canceled", actor, { canceledAt: new Date() });
}

export async function deleteOrder(database: typeof db, orderId: string, actor: Actor) {
  const existing = await findOrderById(database, actor.workspaceId, orderId);
  if (!existing) throw notFound("order_not_found");
  if (existing.status !== "draft") throw badRequest("only_draft_orders_can_be_deleted");
  await archiveOrderRecord(database, orderId, actor.workspaceId);
  await createAuditLog(database, { action: "erp.order.delete", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: orderId, resourceType: "erp_order", workspaceId: actor.workspaceId });
}

export async function listInvoices(database: typeof db, filters: ListInvoicesQuery, actor: Actor) {
  const [invoices, total] = await Promise.all([findInvoices(database, actor.workspaceId, filters), countInvoices(database, actor.workspaceId, filters)]);
  return { invoices, total, limit: filters.limit, page: filters.page };
}

export async function getInvoice(database: typeof db, invoiceId: string, actor: Actor) { const invoice = await findInvoiceById(database, actor.workspaceId, invoiceId); if (!invoice) throw notFound("invoice_not_found"); return invoice; }

export async function createInvoice(database: typeof db, input: CreateInvoiceInput, actor: Actor) {
  const customer = await findCustomerById(database, actor.workspaceId, input.customerId); if (!customer) throw notFound("customer_not_found");
  const seq = await getInvoiceNumberSequence(database, actor.workspaceId) + 1; const number = `INV-${String(seq).padStart(6, "0")}`;
  const calc = calcSubtotal(input.lines);
  const invoice = await insertInvoiceRecord(database, { workspaceId: actor.workspaceId, number, customerId: input.customerId, customerName: customer.displayName, orderId: input.orderId || null, subtotal: calc.subtotal, discountTotal: calc.discountTotal, total: calc.total, currency: input.currency, dueDate: input.dueDate ? new Date(input.dueDate) : null, notes: input.notes, terms: input.terms, createdByMembershipId: actor.membershipId });
  await insertInvoiceItemRecords(database, invoice.id, input.lines.map((line, i) => ({ itemId: line.itemId || null, lineType: line.lineType, name: line.name, description: line.description || null, quantity: line.quantity, unitPrice: line.unitPrice.toFixed(2), discountAmount: line.discountAmount.toFixed(2), discountPercent: line.discountPercent.toFixed(2), subtotal: (line.quantity * line.unitPrice).toFixed(2), total: (line.quantity * line.unitPrice - (line.discountAmount || 0)).toFixed(2), sortOrder: line.sortOrder ?? i })));
  await createAuditLog(database, { action: "erp.invoice.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoice.id, resourceType: "erp_invoice", workspaceId: actor.workspaceId });
  return findInvoiceById(database, actor.workspaceId, invoice.id);
}

export async function issueInvoice(database: typeof db, invoiceId: string, actor: Actor) {
  const existing = await findInvoiceById(database, actor.workspaceId, invoiceId); if (!existing) throw notFound("invoice_not_found");
  if (existing.status !== "draft") throw badRequest("only_draft_invoices_can_be_issued");
  await updateInvoiceRecord(database, invoiceId, actor.workspaceId, { status: "issued", issuedAt: new Date() });
  await createAuditLog(database, { action: "erp.invoice.issue", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoiceId, resourceType: "erp_invoice", workspaceId: actor.workspaceId });
  return findInvoiceById(database, actor.workspaceId, invoiceId);
}

export async function voidInvoice(database: typeof db, invoiceId: string, reason: string, actor: Actor) {
  const existing = await findInvoiceById(database, actor.workspaceId, invoiceId); if (!existing) throw notFound("invoice_not_found");
  if (existing.status === "void") throw badRequest("already_voided");
  await updateInvoiceRecord(database, invoiceId, actor.workspaceId, { status: "void", voidedAt: new Date(), voidReason: reason });
  await createAuditLog(database, { action: "erp.invoice.void", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoiceId, resourceType: "erp_invoice", workspaceId: actor.workspaceId });
  return findInvoiceById(database, actor.workspaceId, invoiceId);
}

export async function recordPayment(database: typeof db, invoiceId: string, input: RecordPaymentInput, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findInvoiceById(d, actor.workspaceId, invoiceId); if (!existing) throw notFound("invoice_not_found");
    if (existing.status === "void") throw badRequest("cannot_pay_voided");
    if (existing.status === "paid") throw badRequest("already_fully_paid");
    if (Number(input.amount) > Number(existing.balanceDue)) throw badRequest("amount_exceeds_balance");
    const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
    await insertPaymentRecord(d, { workspaceId: actor.workspaceId, invoiceId, amount: input.amount.toFixed(2), method: input.method, reference: input.reference || null, notes: input.notes || null, paymentDate, createdByMembershipId: actor.membershipId });
    const newPaid = (Number(existing.amountPaid) + input.amount).toFixed(2); const newBalance = (Number(existing.balanceDue) - input.amount).toFixed(2);
    const newStatus = Number(newBalance) <= 0 ? "paid" : "partially_paid";
    await updateInvoiceRecord(d, invoiceId, actor.workspaceId, { status: newStatus, amountPaid: newPaid, balanceDue: newBalance, paidAt: newStatus === "paid" ? new Date() : undefined });
    await createAuditLog(d, { action: "erp.payment.record", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoiceId, resourceType: "erp_payment", workspaceId: actor.workspaceId });
    return findInvoiceById(d, actor.workspaceId, invoiceId);
  });
}

export async function voidPayment(database: typeof db, paymentId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const payment = await findPaymentById(d, actor.workspaceId, paymentId);
    if (!payment) throw notFound("payment_not_found");
    if (payment.status === "void") throw badRequest("payment_already_voided");

    const invoice = await findInvoiceById(d, actor.workspaceId, payment.invoiceId);
    if (!invoice) throw notFound("invoice_not_found");
    if (invoice.status === "void") throw badRequest("cannot_void_payment_for_voided_invoice");

    await voidPaymentRecord(d, actor.workspaceId, paymentId);

    const amountPaid = await sumRecordedPaymentsForInvoice(d, actor.workspaceId, payment.invoiceId);
    const balanceDue = Math.max(Number(invoice.total) - amountPaid, 0);
    const status = amountPaid <= 0 ? "issued" : balanceDue <= 0 ? "paid" : "partially_paid";

    await updateInvoiceRecord(d, payment.invoiceId, actor.workspaceId, {
      amountPaid: amountPaid.toFixed(2),
      balanceDue: balanceDue.toFixed(2),
      paidAt: status === "paid" ? invoice.paidAt ?? new Date() : null,
      status,
    });

    await createAuditLog(d, { action: "erp.payment.void", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: paymentId, resourceType: "erp_payment", workspaceId: actor.workspaceId });
    return findInvoiceById(d, actor.workspaceId, payment.invoiceId);
  });
}

export async function updateInvoice(database: typeof db, invoiceId: string, input: UpdateInvoiceInput, actor: Actor) {
  const existing = await findInvoiceById(database, actor.workspaceId, invoiceId); if (!existing) throw notFound("invoice_not_found");
  await updateInvoiceRecord(database, invoiceId, actor.workspaceId, { dueDate: input.dueDate ? new Date(input.dueDate) : undefined, notes: input.notes, terms: input.terms });
  return findInvoiceById(database, actor.workspaceId, invoiceId);
}

export async function deleteQuote(database: typeof db, quoteId: string, actor: Actor) {
  const existing = await findQuoteById(database, actor.workspaceId, quoteId);
  if (!existing) throw notFound("quote_not_found");
  if (existing.status !== "draft") throw badRequest("only_draft_quotes_can_be_deleted");
  await archiveQuoteRecord(database, quoteId, actor.workspaceId);
  await createAuditLog(database, { action: "erp.quote.delete", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quoteId, resourceType: "erp_quote", workspaceId: actor.workspaceId });
}
