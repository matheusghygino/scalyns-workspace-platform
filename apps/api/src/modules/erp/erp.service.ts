import { badRequest, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { escapeCsv } from "../../shared/csv.js";
import { calculateDocumentTotals, centsToMoney, FinancialError, moneyToCents, type DocumentLineNumbers } from "@scalyns/erp-domain";
import { sql } from "drizzle-orm";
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
  archiveInvoiceRecord,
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
  findDocumentItemIds,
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
import { validateCustomFieldValues } from "../fields/fields.service.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };

function financial<T>(operation: () => T): T {
  try { return operation(); }
  catch (error) { if (error instanceof FinancialError) throw badRequest(error.code); throw error; }
}

function cents(value: string | number): bigint { return financial(() => moneyToCents(value)); }
function money(value: bigint): string { return financial(() => centsToMoney(value)); }
function positiveAmount(value: number): bigint {
  const amount = cents(value);
  if (amount <= 0n) throw badRequest("amount_must_be_positive");
  return amount;
}

function documentCalculation(lines: QuoteLineItemInput[]) {
  const totals = financial(() => calculateDocumentTotals(lines));
  const records = lines.map((line, index) => {
    const calculated = totals.lines[index]!;
    return {
      itemId: line.itemId || null, lineType: line.lineType, name: line.name.trim(), description: line.description || null,
      quantity: calculated.quantity, unitPrice: calculated.unitPrice, discountAmount: calculated.discountAmount,
      discountPercent: calculated.discountPercent, subtotal: calculated.subtotal, total: calculated.total, sortOrder: line.sortOrder ?? index,
    };
  });
  return { totals, records };
}

async function validateDocumentItems(database: typeof db, lines: QuoteLineItemInput[], workspaceId: string) {
  const ids = [...new Set(lines.flatMap((line) => line.itemId ? [line.itemId] : []))];
  if ((await findDocumentItemIds(database, workspaceId, ids)).length !== ids.length) throw notFound("item_not_found");
}

async function nextDocumentNumber(database: typeof db, workspaceId: string, kind: "quote" | "order" | "invoice") {
  // Serializes numbering within this transaction and tenant, including quote conversions.
  await database.execute(sql`select pg_advisory_xact_lock(hashtext(${workspaceId}), hashtext(${`erp.number.${kind}`}))`);
  const sequence = await (kind === "quote" ? getQuoteNumberSequence : kind === "order" ? getOrderNumberSequence : getInvoiceNumberSequence)(database, workspaceId);
  if (!Number.isSafeInteger(sequence) || sequence < 0 || sequence >= Number.MAX_SAFE_INTEGER) throw badRequest("document_number_out_of_range");
  return `${kind === "quote" ? "ORC" : kind === "order" ? "PED" : "INV"}-${String(sequence + 1).padStart(6, "0")}`;
}

function assertDocumentSnapshot(document: { subtotal: string; discountTotal: string; taxTotal: string; total: string; lines: Array<DocumentLineNumbers & { subtotal: string; total: string }> }) {
  try {
    const expected = calculateDocumentTotals(document.lines);
    if (moneyToCents(document.subtotal) !== moneyToCents(expected.subtotal)
      || moneyToCents(document.discountTotal) !== moneyToCents(expected.discountTotal)
      || moneyToCents(document.total) !== moneyToCents(expected.total) + moneyToCents(document.taxTotal)
      || document.lines.some((line, index) => moneyToCents(line.subtotal) !== moneyToCents(expected.lines[index]!.subtotal) || moneyToCents(line.total) !== moneyToCents(expected.lines[index]!.total))) throw badRequest("document_totals_inconsistent");
  } catch { throw badRequest("document_totals_inconsistent"); }
}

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
  const amount = money(positiveAmount(input.amount));
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const vendor = input.vendorId ? await findVendorById(d, actor.workspaceId, input.vendorId) : null;
    if (input.vendorId && !vendor) throw notFound("vendor_not_found");
    const category = input.categoryId ? await findExpenseCategoryById(d, actor.workspaceId, input.categoryId) : null;
    if (input.categoryId && !category) throw notFound("expense_category_not_found");
    const expense = await createExpenseRecord(d, { ...input, amount, categoryName: category?.name ?? null, createdByMembershipId: actor.membershipId, vendorName: vendor?.displayName ?? null, workspaceId: actor.workspaceId });
    await createAuditLog(d, { action: "erp.expense.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expense.id, resourceType: "erp_expense", workspaceId: actor.workspaceId, metadata: { amount, currency: input.currency } });
    return expense;
  });
}

export async function updateExpense(database: typeof db, expenseId: string, input: UpdateExpenseInput, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findExpenseById(d, actor.workspaceId, expenseId, true);
    if (!existing) throw notFound("expense_not_found");
    if (["paid", "canceled"].includes(existing.status)) throw badRequest("expense_not_editable");
    const paid = cents(existing.amountPaid);
    const amount = input.amount === undefined ? cents(existing.amount) : positiveAmount(input.amount);
    if (amount < paid) throw badRequest("amount_below_paid");
    if (paid > 0n) {
      if (input.currency !== undefined && input.currency !== existing.currency) throw badRequest("currency_change_after_payment");
      if (input.status === "draft") throw badRequest("paid_expense_cannot_return_to_draft");
      if (input.paymentMethod !== undefined && (input.paymentMethod || null) !== existing.paymentMethod
        || input.referenceNumber !== undefined && (input.referenceNumber || null) !== existing.referenceNumber) throw badRequest("payment_details_not_editable");
    }
    const vendor = input.vendorId ? await findVendorById(d, actor.workspaceId, input.vendorId) : null;
    if (input.vendorId && !vendor) throw notFound("vendor_not_found");
    const category = input.categoryId ? await findExpenseCategoryById(d, actor.workspaceId, input.categoryId) : null;
    if (input.categoryId && !category) throw notFound("expense_category_not_found");
    const status = paid > 0n ? amount === paid ? "paid" : "partially_paid" : input.status ?? existing.status;
    const balanceDue = money(amount - paid);
    const expense = await updateExpenseRecord(d, expenseId, actor.workspaceId, { ...input, amount: input.amount === undefined ? undefined : money(amount), balanceDue, status, categoryName: input.categoryId !== undefined ? category?.name ?? null : undefined, vendorName: input.vendorId !== undefined ? vendor?.displayName ?? null : undefined });
    if (!expense) throw notFound("expense_not_found");
    await createAuditLog(d, { action: "erp.expense.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expense.id, resourceType: "erp_expense", workspaceId: actor.workspaceId, metadata: { previousAmount: existing.amount, amount: expense.amount, amountPaid: expense.amountPaid, balanceDue, currency: expense.currency } });
    return expense;
  });
}

export async function archiveExpense(database: typeof db, expenseId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findExpenseById(d, actor.workspaceId, expenseId, true);
    if (!existing) throw notFound("expense_not_found");
    if (cents(existing.amountPaid) > 0n || ["paid", "partially_paid"].includes(existing.status)) throw badRequest("paid_expenses_cannot_be_deleted");
    await archiveExpenseRecord(d, expenseId, actor.workspaceId);
    await createAuditLog(d, { action: "erp.expense.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expenseId, resourceType: "erp_expense", workspaceId: actor.workspaceId });
  });
}

export async function payExpense(database: typeof db, expenseId: string, input: PayExpenseInput, actor: Actor) {
  const payment = positiveAmount(input.amount);
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findExpenseById(d, actor.workspaceId, expenseId, true);
    if (!existing) throw notFound("expense_not_found");
    if (!["open", "partially_paid", "overdue"].includes(existing.status)) throw badRequest("expense_not_payable");
    const total = cents(existing.amount);
    const previousPaid = cents(existing.amountPaid);
    if (payment > total - previousPaid) throw badRequest("amount_exceeds_balance");
    const amountPaid = money(previousPaid + payment);
    const balanceDue = money(total - previousPaid - payment);
    const status = total === previousPaid + payment ? "paid" : "partially_paid";
    const expense = await updateExpensePaymentRecord(d, expenseId, actor.workspaceId, { amountPaid, balanceDue, paidAt: input.paidAt ? new Date(input.paidAt) : new Date(), paymentMethod: input.paymentMethod, referenceNumber: input.referenceNumber || existing.referenceNumber, status });
    await createAuditLog(d, { action: "erp.expense.pay", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expenseId, resourceType: "erp_expense", workspaceId: actor.workspaceId, metadata: { paymentAmount: money(payment), previousPaid: existing.amountPaid, amountPaid, balanceDue, currency: existing.currency, method: input.paymentMethod, reference: input.referenceNumber ?? null } });
    return expense;
  });
}

export async function cancelExpense(database: typeof db, expenseId: string, reason: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findExpenseById(d, actor.workspaceId, expenseId, true);
    if (!existing) throw notFound("expense_not_found");
    if (cents(existing.amountPaid) > 0n || existing.status === "paid") throw badRequest("paid_expenses_cannot_be_canceled");
    if (existing.status === "canceled") throw badRequest("expense_already_canceled");
    const expense = await cancelExpenseRecord(d, expenseId, actor.workspaceId, reason);
    await createAuditLog(d, { action: "erp.expense.cancel", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: expenseId, resourceType: "erp_expense", workspaceId: actor.workspaceId });
    return expense;
  });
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
  await validateCustomFieldValues(database, actor.workspaceId, "customer", input.customFields);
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
  const customFields: Record<string, unknown> = input.customFields === undefined ? (existing.customFields as Record<string, unknown>) : { ...(existing.customFields as Record<string, unknown>), ...input.customFields };
  await validateCustomFieldValues(database, actor.workspaceId, "customer", customFields);

  const customer = await updateCustomerRecord(database, customerId, actor.workspaceId, { ...input, customFields });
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
  await validateCustomFieldValues(database, actor.workspaceId, "vendor", input.customFields);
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
  const customFields: Record<string, unknown> = input.customFields === undefined ? (existing.customFields as Record<string, unknown>) : { ...(existing.customFields as Record<string, unknown>), ...input.customFields };
  await validateCustomFieldValues(database, actor.workspaceId, "vendor", customFields);

  const vendor = await updateVendorRecord(database, vendorId, actor.workspaceId, { ...input, customFields });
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
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    await d.execute(sql`select id from erp_items where id = ${input.itemId}::uuid and workspace_id = ${actor.workspaceId}::uuid for update`);
    const item = await findItemById(d, actor.workspaceId, input.itemId);
    if (!item || item.archivedAt) throw notFound("item_not_found");
    if (item.itemType !== "product" || !item.trackInventory) throw badRequest("item_inventory_disabled");
    const currentBalance = await getInventoryBalance(d, actor.workspaceId, input.itemId);
    let balanceAfter: number;

    if (input.type === "in") balanceAfter = currentBalance + input.quantity;
    else if (input.type === "out") {
      if (currentBalance < input.quantity) throw badRequest("insufficient_stock");
      balanceAfter = currentBalance - input.quantity;
    } else balanceAfter = input.quantity;

    const movement = await createMovementRecord(d, {
      workspaceId: actor.workspaceId,
      itemId: input.itemId,
      type: input.type,
      quantity: input.quantity,
      balanceBefore: currentBalance,
      balanceAfter,
      notes: input.notes,
      createdByMembershipId: actor.membershipId,
    });

    await upsertInventoryBalance(d, actor.workspaceId, input.itemId, balanceAfter);
    await createAuditLog(d, {
      action: "erp.inventory.movement",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceId: movement.id,
      resourceType: "erp_inventory_movement",
      workspaceId: actor.workspaceId,
    });
    return movement;
  });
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
  const { totals, records } = documentCalculation(input.lines);
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const customer = await findCustomerById(d, actor.workspaceId, input.customerId);
    if (!customer || customer.archivedAt) throw notFound("customer_not_found");
    await validateDocumentItems(d, input.lines, actor.workspaceId);
    const number = await nextDocumentNumber(d, actor.workspaceId, "quote");
    const quote = await insertQuoteRecord(d, { workspaceId: actor.workspaceId, number, customerId: input.customerId, customerName: customer.displayName, subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxTotal: totals.taxTotal, total: totals.total, currency: input.currency, notes: input.notes, terms: input.terms, createdByMembershipId: actor.membershipId });
    await insertQuoteItemRecords(d, quote.id, records);
    await createAuditLog(d, { action: "erp.quote.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quote.id, resourceType: "erp_quote", workspaceId: actor.workspaceId, metadata: { total: totals.total, currency: input.currency } });
    return findQuoteById(d, actor.workspaceId, quote.id);
  });
}

export async function updateQuote(database: typeof db, quoteId: string, input: UpdateQuoteInput, actor: Actor) {
  const calculation = input.lines ? documentCalculation(input.lines) : null;
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findQuoteById(d, actor.workspaceId, quoteId, true);
    if (!existing) throw notFound("quote_not_found");
    if (existing.status !== "draft") throw badRequest("only_draft_quotes_can_be_edited");
    if (input.currency !== undefined && input.currency !== existing.currency && !input.lines) throw badRequest("currency_change_requires_lines");
    const customer = input.customerId ? await findCustomerById(d, actor.workspaceId, input.customerId) : null;
    if (input.customerId && (!customer || customer.archivedAt)) throw notFound("customer_not_found");
    if (calculation) {
      await validateDocumentItems(d, input.lines!, actor.workspaceId);
      await deleteQuoteItemRecords(d, quoteId);
      await insertQuoteItemRecords(d, quoteId, calculation.records);
    }
    await updateQuoteRecord(d, quoteId, actor.workspaceId, {
      customerId: input.customerId, customerName: customer?.displayName ?? existing.customerName, currency: input.currency,
      notes: input.notes, terms: input.terms, subtotal: calculation?.totals.subtotal, discountTotal: calculation?.totals.discountTotal,
      taxTotal: calculation?.totals.taxTotal, total: calculation?.totals.total,
    });
    await createAuditLog(d, { action: "erp.quote.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quoteId, resourceType: "erp_quote", workspaceId: actor.workspaceId, metadata: { previousTotal: existing.total, total: calculation?.totals.total ?? existing.total } });
    return findQuoteById(d, actor.workspaceId, quoteId);
  });
}

async function transitionQuote(database: typeof db, quoteId: string, status: string, actor: Actor, extra?: Record<string, unknown>) {
  const allowed: Record<string, string[]> = { sent: ["draft"], accepted: ["sent"], rejected: ["sent"], canceled: ["draft", "sent", "accepted", "expired", "rejected"] };
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findQuoteById(d, actor.workspaceId, quoteId, true);
    if (!existing) throw notFound("quote_not_found");
    if (!allowed[status]?.includes(existing.status)) throw badRequest("invalid_quote_transition");
    if (status === "sent" || status === "accepted") assertDocumentSnapshot(existing);
    await updateQuoteRecord(d, quoteId, actor.workspaceId, { status, ...extra } as never);
    await createAuditLog(d, { action: `erp.quote.${status}`, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quoteId, resourceType: "erp_quote", workspaceId: actor.workspaceId });
    return findQuoteById(d, actor.workspaceId, quoteId);
  });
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
  const { totals, records } = documentCalculation(input.lines);
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const customer = await findCustomerById(d, actor.workspaceId, input.customerId);
    if (!customer || customer.archivedAt) throw notFound("customer_not_found");
    await validateDocumentItems(d, input.lines, actor.workspaceId);
    const number = await nextDocumentNumber(d, actor.workspaceId, "order");
    const order = await insertOrderRecord(d, { workspaceId: actor.workspaceId, number, customerId: input.customerId, customerName: customer.displayName, subtotal: totals.subtotal, discountTotal: totals.discountTotal, taxTotal: totals.taxTotal, total: totals.total, currency: input.currency, notes: input.notes, terms: input.terms, createdByMembershipId: actor.membershipId });
    await insertOrderItemRecords(d, order.id, records);
    await createAuditLog(d, { action: "erp.order.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: order.id, resourceType: "erp_order", workspaceId: actor.workspaceId, metadata: { total: totals.total, currency: input.currency } });
    return findOrderById(d, actor.workspaceId, order.id);
  });
}

export async function convertQuoteToOrder(database: typeof db, quoteId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const quote = await findQuoteById(d, actor.workspaceId, quoteId, true);
    if (!quote) throw notFound("quote_not_found");
    if (quote.status !== "accepted") throw badRequest("only_accepted_quotes_can_be_converted");
    assertDocumentSnapshot(quote);
    const number = await nextDocumentNumber(d, actor.workspaceId, "order");
    const order = await insertOrderRecord(d, { workspaceId: actor.workspaceId, number, customerId: quote.customerId, customerName: quote.customerName, quoteId: quote.id, subtotal: quote.subtotal, discountTotal: quote.discountTotal, taxTotal: quote.taxTotal, total: quote.total, currency: quote.currency, notes: quote.notes, terms: quote.terms, createdByMembershipId: actor.membershipId });
    await insertOrderItemRecords(d, order.id, quote.lines.map((line, index) => ({ itemId: line.itemId, lineType: line.lineType, name: line.name, description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, discountAmount: line.discountAmount, discountPercent: line.discountPercent, subtotal: line.subtotal, total: line.total, sortOrder: index })));
    await updateQuoteRecord(d, quoteId, actor.workspaceId, { status: "converted" });
    await createAuditLog(d, { action: "erp.order.create_from_quote", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: order.id, resourceType: "erp_order", workspaceId: actor.workspaceId, metadata: { quoteId, total: order.total } });
    return findOrderById(d, actor.workspaceId, order.id);
  });
}

export async function updateOrder(database: typeof db, orderId: string, input: UpdateOrderInput, actor: Actor) {
  const calculation = input.lines ? documentCalculation(input.lines) : null;
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findOrderById(d, actor.workspaceId, orderId, true);
    if (!existing) throw notFound("order_not_found");
    if (existing.status !== "draft") throw badRequest("only_draft_orders_can_be_edited");
    if (calculation) {
      await validateDocumentItems(d, input.lines!, actor.workspaceId);
      await deleteOrderItemRecords(d, orderId);
      await insertOrderItemRecords(d, orderId, calculation.records);
    }
    await updateOrderRecord(d, orderId, actor.workspaceId, { notes: input.notes, terms: input.terms, subtotal: calculation?.totals.subtotal, discountTotal: calculation?.totals.discountTotal, taxTotal: calculation?.totals.taxTotal, total: calculation?.totals.total });
    await createAuditLog(d, { action: "erp.order.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: orderId, resourceType: "erp_order", workspaceId: actor.workspaceId, metadata: { previousTotal: existing.total, total: calculation?.totals.total ?? existing.total } });
    return findOrderById(d, actor.workspaceId, orderId);
  });
}

async function transitionOrder(database: typeof db, orderId: string, status: string, actor: Actor, extra?: Record<string, unknown>) {
  const allowed: Record<string, string[]> = { confirmed: ["draft"], fulfilled: ["confirmed", "in_progress"], canceled: ["draft", "confirmed", "in_progress"] };
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findOrderById(d, actor.workspaceId, orderId, true);
    if (!existing) throw notFound("order_not_found");
    if (!allowed[status]?.includes(existing.status)) throw badRequest("invalid_order_transition");
    if (status !== "canceled") assertDocumentSnapshot(existing);
    await updateOrderRecord(d, orderId, actor.workspaceId, { status, ...extra } as never);
    await createAuditLog(d, { action: `erp.order.${status}`, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: orderId, resourceType: "erp_order", workspaceId: actor.workspaceId });
    return findOrderById(d, actor.workspaceId, orderId);
  });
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
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findOrderById(d, actor.workspaceId, orderId, true);
    if (!existing) throw notFound("order_not_found");
    if (existing.status !== "draft") throw badRequest("only_draft_orders_can_be_deleted");
    await archiveOrderRecord(d, orderId, actor.workspaceId);
    await createAuditLog(d, { action: "erp.order.delete", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: orderId, resourceType: "erp_order", workspaceId: actor.workspaceId });
  });
}

export async function listInvoices(database: typeof db, filters: ListInvoicesQuery, actor: Actor) {
  const [invoices, total] = await Promise.all([findInvoices(database, actor.workspaceId, filters), countInvoices(database, actor.workspaceId, filters)]);
  return { invoices, total, limit: filters.limit, page: filters.page };
}

export async function getInvoice(database: typeof db, invoiceId: string, actor: Actor) { const invoice = await findInvoiceById(database, actor.workspaceId, invoiceId); if (!invoice) throw notFound("invoice_not_found"); return invoice; }

export async function createInvoice(database: typeof db, input: CreateInvoiceInput, actor: Actor) {
  const { totals, records } = documentCalculation(input.lines);
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const customer = await findCustomerById(d, actor.workspaceId, input.customerId);
    if (!customer || customer.archivedAt) throw notFound("customer_not_found");
    await validateDocumentItems(d, input.lines, actor.workspaceId);
    if (input.orderId) {
      const order = await findOrderById(d, actor.workspaceId, input.orderId);
      if (!order || order.archivedAt) throw notFound("order_not_found");
      if (order.customerId !== input.customerId || order.status === "canceled") throw badRequest("invalid_invoice_order");
    }
    const number = await nextDocumentNumber(d, actor.workspaceId, "invoice");
    const invoice = await insertInvoiceRecord(d, { workspaceId: actor.workspaceId, number, customerId: input.customerId, customerName: customer.displayName, orderId: input.orderId || null, subtotal: totals.subtotal, discountTotal: totals.discountTotal, total: totals.total, currency: input.currency, dueDate: input.dueDate ? new Date(input.dueDate) : null, notes: input.notes, terms: input.terms, createdByMembershipId: actor.membershipId });
    await insertInvoiceItemRecords(d, invoice.id, records);
    await createAuditLog(d, { action: "erp.invoice.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoice.id, resourceType: "erp_invoice", workspaceId: actor.workspaceId, metadata: { total: totals.total, currency: input.currency } });
    return findInvoiceById(d, actor.workspaceId, invoice.id);
  });
}

export async function issueInvoice(database: typeof db, invoiceId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findInvoiceById(d, actor.workspaceId, invoiceId, true);
    if (!existing) throw notFound("invoice_not_found");
    if (existing.status !== "draft") throw badRequest("only_draft_invoices_can_be_issued");
    assertDocumentSnapshot(existing);
    if (cents(existing.amountPaid) > 0n || cents(await sumRecordedPaymentsForInvoice(d, actor.workspaceId, invoiceId)) > 0n) throw badRequest("draft_invoice_has_payments");
    await updateInvoiceRecord(d, invoiceId, actor.workspaceId, { status: "issued", issuedAt: new Date(), balanceDue: existing.total });
    await createAuditLog(d, { action: "erp.invoice.issue", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoiceId, resourceType: "erp_invoice", workspaceId: actor.workspaceId });
    return findInvoiceById(d, actor.workspaceId, invoiceId);
  });
}

export async function voidInvoice(database: typeof db, invoiceId: string, reason: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findInvoiceById(d, actor.workspaceId, invoiceId, true);
    if (!existing) throw notFound("invoice_not_found");
    if (existing.status === "void") throw badRequest("already_voided");
    if (cents(existing.amountPaid) > 0n || cents(await sumRecordedPaymentsForInvoice(d, actor.workspaceId, invoiceId)) > 0n) throw badRequest("paid_invoices_require_payment_reversal");
    await updateInvoiceRecord(d, invoiceId, actor.workspaceId, { status: "void", voidedAt: new Date(), voidReason: reason, balanceDue: "0.00", paidAt: null });
    await createAuditLog(d, { action: "erp.invoice.void", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoiceId, resourceType: "erp_invoice", workspaceId: actor.workspaceId, metadata: { reason, total: existing.total } });
    return findInvoiceById(d, actor.workspaceId, invoiceId);
  });
}

export async function recordPayment(database: typeof db, invoiceId: string, input: RecordPaymentInput, actor: Actor) {
  const amount = positiveAmount(input.amount);
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findInvoiceById(d, actor.workspaceId, invoiceId, true); if (!existing) throw notFound("invoice_not_found");
    if (existing.status === "void") throw badRequest("cannot_pay_voided");
    if (existing.status === "paid") throw badRequest("already_fully_paid");
    if (!["issued", "partially_paid", "overdue"].includes(existing.status)) throw badRequest("invoice_not_payable");
    const total = cents(existing.total);
    const previousPaid = cents(await sumRecordedPaymentsForInvoice(d, actor.workspaceId, invoiceId));
    if (amount > total - previousPaid) throw badRequest("amount_exceeds_balance");
    const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
    const payment = await insertPaymentRecord(d, { workspaceId: actor.workspaceId, invoiceId, amount: money(amount), method: input.method, reference: input.reference || null, notes: input.notes || null, paymentDate, createdByMembershipId: actor.membershipId });
    const newPaid = money(previousPaid + amount);
    const newBalance = money(total - previousPaid - amount);
    const newStatus = total === previousPaid + amount ? "paid" : "partially_paid";
    await updateInvoiceRecord(d, invoiceId, actor.workspaceId, { status: newStatus, amountPaid: newPaid, balanceDue: newBalance, paidAt: newStatus === "paid" ? new Date() : undefined });
    await createAuditLog(d, { action: "erp.payment.record", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: payment.id, resourceType: "erp_payment", workspaceId: actor.workspaceId, metadata: { invoiceId, amount: money(amount), previousPaid: money(previousPaid), amountPaid: newPaid, balanceDue: newBalance } });
    return findInvoiceById(d, actor.workspaceId, invoiceId);
  });
}

export async function voidPayment(database: typeof db, paymentId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const reference = await findPaymentById(d, actor.workspaceId, paymentId);
    if (!reference) throw notFound("payment_not_found");
    // All receipt mutations lock the invoice first, then the individual receipt.
    const invoice = await findInvoiceById(d, actor.workspaceId, reference.invoiceId, true);
    if (!invoice) throw notFound("invoice_not_found");
    if (invoice.status === "void") throw badRequest("cannot_void_payment_for_voided_invoice");
    const payment = await findPaymentById(d, actor.workspaceId, paymentId, true);
    if (!payment) throw notFound("payment_not_found");
    if (payment.status === "void") throw badRequest("payment_already_voided");

    await voidPaymentRecord(d, actor.workspaceId, paymentId);

    const amountPaid = cents(await sumRecordedPaymentsForInvoice(d, actor.workspaceId, payment.invoiceId));
    const total = cents(invoice.total);
    const balanceDue = total > amountPaid ? total - amountPaid : 0n;
    const status = amountPaid === 0n ? "issued" : balanceDue === 0n ? "paid" : "partially_paid";

    await updateInvoiceRecord(d, payment.invoiceId, actor.workspaceId, {
      amountPaid: money(amountPaid),
      balanceDue: money(balanceDue),
      paidAt: status === "paid" ? invoice.paidAt ?? new Date() : null,
      status,
    });

    await createAuditLog(d, { action: "erp.payment.void", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: paymentId, resourceType: "erp_payment", workspaceId: actor.workspaceId, metadata: { invoiceId: payment.invoiceId, amount: payment.amount, amountPaid: money(amountPaid), balanceDue: money(balanceDue) } });
    return findInvoiceById(d, actor.workspaceId, payment.invoiceId);
  });
}

export async function updateInvoice(database: typeof db, invoiceId: string, input: UpdateInvoiceInput, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findInvoiceById(d, actor.workspaceId, invoiceId, true);
    if (!existing) throw notFound("invoice_not_found");
    if (existing.status === "void") throw badRequest("invoice_not_editable");
    await updateInvoiceRecord(d, invoiceId, actor.workspaceId, { dueDate: input.dueDate === undefined ? undefined : input.dueDate ? new Date(input.dueDate) : null, notes: input.notes, terms: input.terms });
    await createAuditLog(d, { action: "erp.invoice.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoiceId, resourceType: "erp_invoice", workspaceId: actor.workspaceId });
    return findInvoiceById(d, actor.workspaceId, invoiceId);
  });
}

export async function deleteInvoice(database: typeof db, invoiceId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findInvoiceById(d, actor.workspaceId, invoiceId, true);
    if (!existing) throw notFound("invoice_not_found");
    if (existing.status !== "draft" || cents(existing.amountPaid) > 0n || cents(await sumRecordedPaymentsForInvoice(d, actor.workspaceId, invoiceId)) > 0n) throw badRequest("only_unpaid_draft_invoices_can_be_deleted");
    await archiveInvoiceRecord(d, invoiceId, actor.workspaceId);
    await createAuditLog(d, { action: "erp.invoice.delete", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invoiceId, resourceType: "erp_invoice", workspaceId: actor.workspaceId });
  });
}

export async function deleteQuote(database: typeof db, quoteId: string, actor: Actor) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const existing = await findQuoteById(d, actor.workspaceId, quoteId, true);
    if (!existing) throw notFound("quote_not_found");
    if (existing.status !== "draft") throw badRequest("only_draft_quotes_can_be_deleted");
    await archiveQuoteRecord(d, quoteId, actor.workspaceId);
    await createAuditLog(d, { action: "erp.quote.delete", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: quoteId, resourceType: "erp_quote", workspaceId: actor.workspaceId });
  });
}
