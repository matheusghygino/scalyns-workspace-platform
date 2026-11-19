import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { erpCustomers, erpExpenseCategories, erpExpenses, erpInventoryBalance, erpInventoryMovements, erpInvoiceItems, erpInvoices, erpItemCategories, erpItems, erpOrderItems, erpOrders, erpPayments, erpQuoteItems, erpQuotes, erpSettings, erpVendors, type db } from "@scalyns/db";

import type { CreateCustomerInput, CreateExpenseInput, CreateItemInput, CreateVendorInput, ErpReportQuery, ListCustomersQuery, ListExpensesQuery, ListItemsQuery, ListVendorsQuery, UpdateCustomerInput, UpdateErpSettingsInput, UpdateExpenseInput, UpdateItemInput, UpdateVendorInput } from "./erp.validators.js";

export type CustomerRecord = typeof erpCustomers.$inferSelect;
export type ItemRecord = typeof erpItems.$inferSelect;
export type VendorRecord = typeof erpVendors.$inferSelect;
export type ErpSettingsRecord = typeof erpSettings.$inferSelect;
export type ExpenseRecord = typeof erpExpenses.$inferSelect;
export type ExpenseCategoryRecord = typeof erpExpenseCategories.$inferSelect;
export type ErpReportRow = Record<string, number | string | null>;

const erpSettingsDefaults = {
  allowNegativeStock: false,
  automaticStockMovement: "manual_only",
  defaultCurrency: "BRL",
  defaultDueDays: 0,
  defaultPaymentTerms: "due_on_receipt",
  invoicePrefix: "INV",
  nextInvoiceNumber: 1,
  nextOrderNumber: 1,
  nextQuoteNumber: 1,
  orderPrefix: "PED",
  quotePrefix: "ORC",
} as const;

export async function getOrCreateErpSettings(database: typeof db, workspaceId: string): Promise<ErpSettingsRecord> {
  const [existing] = await database.select().from(erpSettings).where(eq(erpSettings.workspaceId, workspaceId)).limit(1);
  if (existing) return existing;

  const [created] = await database
    .insert(erpSettings)
    .values({ workspaceId, ...erpSettingsDefaults })
    .onConflictDoUpdate({ target: erpSettings.workspaceId, set: { updatedAt: new Date() } })
    .returning();
  return created!;
}

export async function updateErpSettingsRecord(database: typeof db, workspaceId: string, input: UpdateErpSettingsInput): Promise<ErpSettingsRecord> {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  for (const field of ["companyLegalName", "companyDisplayName", "taxId", "billingEmail", "phone", "address", "defaultCurrency", "quotePrefix", "orderPrefix", "invoicePrefix", "nextQuoteNumber", "nextOrderNumber", "nextInvoiceNumber", "defaultPaymentTerms", "defaultInvoiceNotes", "defaultInvoiceFooter", "defaultDueDays", "allowNegativeStock", "automaticStockMovement"] as const) {
    if (input[field] !== undefined) values[field] = input[field] === "" ? null : input[field];
  }

  const [row] = await database
    .insert(erpSettings)
    .values({ workspaceId, ...erpSettingsDefaults, ...values })
    .onConflictDoUpdate({ target: erpSettings.workspaceId, set: values })
    .returning();
  return row!;
}

export async function getErpDashboardMetrics(database: typeof db, workspaceId: string) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const [revenue, receivables, overdueReceivables, payables, overduePayables, periodExpenses, inventoryValue, lowStock, quotesByStatus, ordersByStatus] = await Promise.all([
    database
      .select({ total: sql<string>`coalesce(sum(${erpInvoices.amountPaid}), 0)` })
      .from(erpInvoices)
      .where(and(eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt), sql`${erpInvoices.status} <> 'void'`)),
    database
      .select({ total: sql<string>`coalesce(sum(${erpInvoices.balanceDue}), 0)` })
      .from(erpInvoices)
      .where(and(eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt), inArray(erpInvoices.status, ["issued", "partially_paid", "overdue"]))),
    database
      .select({ total: sql<string>`coalesce(sum(${erpInvoices.balanceDue}), 0)` })
      .from(erpInvoices)
      .where(and(eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt), inArray(erpInvoices.status, ["issued", "partially_paid", "overdue"]), sql`${erpInvoices.balanceDue} > 0`, sql`(${erpInvoices.dueDate} at time zone 'UTC')::date < (now() at time zone 'UTC')::date`)),
    database
      .select({ total: sql<string>`coalesce(sum(${erpExpenses.balanceDue}), 0)` })
      .from(erpExpenses)
      .where(and(eq(erpExpenses.workspaceId, workspaceId), isNull(erpExpenses.archivedAt), inArray(erpExpenses.status, ["open", "partially_paid", "overdue"]))),
    database
      .select({ total: sql<string>`coalesce(sum(${erpExpenses.balanceDue}), 0)` })
      .from(erpExpenses)
      .where(and(eq(erpExpenses.workspaceId, workspaceId), isNull(erpExpenses.archivedAt), inArray(erpExpenses.status, ["open", "partially_paid", "overdue"]), sql`${erpExpenses.balanceDue} > 0`, sql`(${erpExpenses.dueDate} at time zone 'UTC')::date < (now() at time zone 'UTC')::date`)),
    database
      .select({ total: sql<string>`coalesce(sum(${erpExpenses.amount}), 0)` })
      .from(erpExpenses)
      .where(and(eq(erpExpenses.workspaceId, workspaceId), isNull(erpExpenses.archivedAt), sql`${erpExpenses.status} not in ('draft', 'canceled')`, sql`${erpExpenses.createdAt} >= ${monthStart}`)),
    database
      .select({ total: sql<string>`coalesce(sum(${erpInventoryBalance.quantity} * coalesce(${erpItems.costPrice}, 0)), 0)` })
      .from(erpInventoryBalance)
      .innerJoin(erpItems, eq(erpInventoryBalance.itemId, erpItems.id))
      .where(and(eq(erpInventoryBalance.workspaceId, workspaceId), isNull(erpItems.archivedAt))),
    database
      .select({ count: sql<number>`count(*)` })
      .from(erpItems)
      .leftJoin(erpInventoryBalance, and(eq(erpInventoryBalance.itemId, erpItems.id), eq(erpInventoryBalance.workspaceId, workspaceId)))
      .where(and(eq(erpItems.workspaceId, workspaceId), eq(erpItems.trackInventory, true), isNull(erpItems.archivedAt), sql`${erpItems.reorderPoint} is not null`, sql`coalesce(${erpInventoryBalance.quantity}, 0) <= ${erpItems.reorderPoint}`)),
    database
      .select({ count: sql<number>`count(*)`, status: erpQuotes.status })
      .from(erpQuotes)
      .where(and(eq(erpQuotes.workspaceId, workspaceId), isNull(erpQuotes.archivedAt)))
      .groupBy(erpQuotes.status),
    database
      .select({ count: sql<number>`count(*)`, status: erpOrders.status })
      .from(erpOrders)
      .where(and(eq(erpOrders.workspaceId, workspaceId), isNull(erpOrders.archivedAt)))
      .groupBy(erpOrders.status),
  ]);

  return {
    inventoryValue: Number(inventoryValue[0]?.total ?? 0),
    lowStockCount: Number(lowStock[0]?.count ?? 0),
    openPayables: Number(payables[0]?.total ?? 0),
    openReceivables: Number(receivables[0]?.total ?? 0),
    ordersByStatus: Object.fromEntries(ordersByStatus.map((row) => [row.status, Number(row.count ?? 0)])),
    overduePayables: Number(overduePayables[0]?.total ?? 0),
    overdueReceivables: Number(overdueReceivables[0]?.total ?? 0),
    quotesByStatus: Object.fromEntries(quotesByStatus.map((row) => [row.status, Number(row.count ?? 0)])),
    revenue: Number(revenue[0]?.total ?? 0),
    totalExpensesThisPeriod: Number(periodExpenses[0]?.total ?? 0),
  };
}

export async function getErpReportRows(database: typeof db, workspaceId: string, query: ErpReportQuery): Promise<ErpReportRow[]> {
  const from = query.from ? new Date(query.from) : undefined;
  const to = query.to ? new Date(query.to) : undefined;
  const invoiceDateConditions = dateConditions(erpInvoices.createdAt, from, to);
  const expenseDateConditions = dateConditions(erpExpenses.createdAt, from, to);

  if (query.report === "revenue") {
    return database
      .select({ amountPaid: erpInvoices.amountPaid, balanceDue: erpInvoices.balanceDue, customer: erpInvoices.customerName, date: sql<string>`to_char(${erpInvoices.createdAt}, 'YYYY-MM-DD')`, number: erpInvoices.number, status: erpInvoices.status, total: erpInvoices.total })
      .from(erpInvoices)
      .where(and(eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt), sql`${erpInvoices.status} <> 'void'`, ...invoiceDateConditions))
      .orderBy(desc(erpInvoices.createdAt));
  }

  if (query.report === "receivables") {
    return database
      .select({ balanceDue: erpInvoices.balanceDue, customer: erpInvoices.customerName, dueDate: sql<string>`to_char(${erpInvoices.dueDate}, 'YYYY-MM-DD')`, number: erpInvoices.number, status: erpInvoices.status, total: erpInvoices.total })
      .from(erpInvoices)
      .where(and(eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt), inArray(erpInvoices.status, ["issued", "partially_paid", "overdue"]), ...invoiceDateConditions))
      .orderBy(erpInvoices.dueDate);
  }

  if (query.report === "payables" || query.report === "expenses") {
    const statusFilter = query.report === "payables" ? inArray(erpExpenses.status, ["open", "partially_paid", "overdue"]) : sql`${erpExpenses.status} <> 'canceled'`;
    return database
      .select({ amount: erpExpenses.amount, balanceDue: erpExpenses.balanceDue, category: erpExpenses.categoryName, description: erpExpenses.description, dueDate: sql<string>`to_char(${erpExpenses.dueDate}, 'YYYY-MM-DD')`, status: erpExpenses.status, type: erpExpenses.type, vendor: erpExpenses.vendorName })
      .from(erpExpenses)
      .where(and(eq(erpExpenses.workspaceId, workspaceId), isNull(erpExpenses.archivedAt), statusFilter, ...expenseDateConditions))
      .orderBy(erpExpenses.dueDate);
  }

  if (query.report === "inventory") {
    return database
      .select({ costPrice: erpItems.costPrice, item: erpItems.name, quantity: sql<number>`coalesce(${erpInventoryBalance.quantity}, 0)`, reorderPoint: erpItems.reorderPoint, sku: erpItems.sku, value: sql<string>`coalesce(${erpInventoryBalance.quantity}, 0) * coalesce(${erpItems.costPrice}, 0)` })
      .from(erpItems)
      .leftJoin(erpInventoryBalance, and(eq(erpInventoryBalance.itemId, erpItems.id), eq(erpInventoryBalance.workspaceId, workspaceId)))
      .where(and(eq(erpItems.workspaceId, workspaceId), eq(erpItems.trackInventory, true), isNull(erpItems.archivedAt)))
      .orderBy(erpItems.name);
  }

  if (query.report === "sales_by_customer") {
    return database
      .select({ customer: erpInvoices.customerName, invoices: sql<number>`count(*)`, revenue: sql<string>`coalesce(sum(${erpInvoices.total}), 0)` })
      .from(erpInvoices)
      .where(and(eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt), sql`${erpInvoices.status} <> 'void'`, ...invoiceDateConditions))
      .groupBy(erpInvoices.customerName)
      .orderBy(sql`coalesce(sum(${erpInvoices.total}), 0) desc`);
  }

  return database
    .select({ item: erpInvoiceItems.name, quantity: sql<number>`coalesce(sum(${erpInvoiceItems.quantity}), 0)`, revenue: sql<string>`coalesce(sum(${erpInvoiceItems.total}), 0)` })
    .from(erpInvoiceItems)
    .innerJoin(erpInvoices, eq(erpInvoiceItems.invoiceId, erpInvoices.id))
    .where(and(eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt), sql`${erpInvoices.status} <> 'void'`, ...invoiceDateConditions))
    .groupBy(erpInvoiceItems.name)
    .orderBy(sql`coalesce(sum(${erpInvoiceItems.total}), 0) desc`);
}

function dateConditions(column: typeof erpInvoices.createdAt | typeof erpExpenses.createdAt, from?: Date, to?: Date): SQL[] {
  const conditions: SQL[] = [];
  if (from) conditions.push(sql`${column} >= ${from}`);
  if (to) conditions.push(sql`${column} < ${new Date(to.getTime() + 24 * 60 * 60 * 1000)}`);
  return conditions;
}

export async function findExpenseCategories(database: typeof db, workspaceId: string, search?: string): Promise<ExpenseCategoryRecord[]> {
  const conditions = [eq(erpExpenseCategories.workspaceId, workspaceId), isNull(erpExpenseCategories.archivedAt)];
  if (search) conditions.push(ilike(erpExpenseCategories.name, `%${search}%`));
  return database.select().from(erpExpenseCategories).where(and(...conditions)).orderBy(desc(erpExpenseCategories.updatedAt)).limit(100);
}

export async function findExpenseCategoryById(database: typeof db, workspaceId: string, categoryId: string): Promise<ExpenseCategoryRecord | undefined> {
  const [row] = await database.select().from(erpExpenseCategories).where(and(eq(erpExpenseCategories.id, categoryId), eq(erpExpenseCategories.workspaceId, workspaceId))).limit(1);
  return row;
}

export async function createExpenseCategoryRecord(database: typeof db, input: { color?: string | null; name: string; workspaceId: string }): Promise<ExpenseCategoryRecord> {
  const [row] = await database.insert(erpExpenseCategories).values({ color: input.color || null, name: input.name.trim().replace(/\s+/g, " "), workspaceId: input.workspaceId }).returning();
  return row!;
}

export async function updateExpenseCategoryRecord(database: typeof db, categoryId: string, workspaceId: string, input: { color?: string | null; name?: string }): Promise<ExpenseCategoryRecord | undefined> {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) values.name = input.name.trim().replace(/\s+/g, " ");
  if (input.color !== undefined) values.color = input.color || null;
  const [row] = await database.update(erpExpenseCategories).set(values).where(and(eq(erpExpenseCategories.id, categoryId), eq(erpExpenseCategories.workspaceId, workspaceId))).returning();
  return row;
}

export async function archiveExpenseCategoryRecord(database: typeof db, categoryId: string, workspaceId: string): Promise<void> {
  await database.update(erpExpenseCategories).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpExpenseCategories.id, categoryId), eq(erpExpenseCategories.workspaceId, workspaceId)));
}

export async function findExpenses(database: typeof db, workspaceId: string, filters: ListExpensesQuery): Promise<ExpenseRecord[]> {
  const conditions: SQL[] = [eq(erpExpenses.workspaceId, workspaceId), isNull(erpExpenses.archivedAt)];
  if (filters.status) conditions.push(eq(erpExpenses.status, filters.status));
  if (filters.type) conditions.push(eq(erpExpenses.type, filters.type));
  if (filters.vendorId) conditions.push(eq(erpExpenses.vendorId, filters.vendorId));
  if (filters.categoryId) conditions.push(eq(erpExpenses.categoryId, filters.categoryId));
  if (filters.search) conditions.push(or(ilike(erpExpenses.description, `%${filters.search}%`), ilike(erpExpenses.vendorName, `%${filters.search}%`), ilike(erpExpenses.referenceNumber, `%${filters.search}%`))!);
  return database.select().from(erpExpenses).where(and(...conditions)).orderBy(desc(erpExpenses.createdAt)).limit(filters.limit).offset((filters.page - 1) * filters.limit);
}

export async function countExpenses(database: typeof db, workspaceId: string, filters: ListExpensesQuery): Promise<number> {
  const conditions: SQL[] = [eq(erpExpenses.workspaceId, workspaceId), isNull(erpExpenses.archivedAt)];
  if (filters.status) conditions.push(eq(erpExpenses.status, filters.status));
  if (filters.type) conditions.push(eq(erpExpenses.type, filters.type));
  if (filters.vendorId) conditions.push(eq(erpExpenses.vendorId, filters.vendorId));
  if (filters.categoryId) conditions.push(eq(erpExpenses.categoryId, filters.categoryId));
  if (filters.search) conditions.push(or(ilike(erpExpenses.description, `%${filters.search}%`), ilike(erpExpenses.vendorName, `%${filters.search}%`), ilike(erpExpenses.referenceNumber, `%${filters.search}%`))!);
  const [result] = await database.select({ count: sql<number>`count(*)` }).from(erpExpenses).where(and(...conditions));
  return Number(result?.count ?? 0);
}

export async function countExpensesByStatus(database: typeof db, workspaceId: string): Promise<{ open: number; overdue: number; paid: number; total: number }> {
  const base = [eq(erpExpenses.workspaceId, workspaceId), isNull(erpExpenses.archivedAt)];
  const [total, open, overdue, paid] = await Promise.all([
    database.select({ count: sql<number>`count(*)` }).from(erpExpenses).where(and(...base)),
    database.select({ count: sql<number>`count(*)` }).from(erpExpenses).where(and(...base, inArray(erpExpenses.status, ["open", "partially_paid", "overdue"]))),
    database.select({ count: sql<number>`count(*)` }).from(erpExpenses).where(and(...base, inArray(erpExpenses.status, ["open", "partially_paid", "overdue"]), sql`${erpExpenses.balanceDue} > 0`, sql`(${erpExpenses.dueDate} at time zone 'UTC')::date < (now() at time zone 'UTC')::date`)),
    database.select({ count: sql<number>`count(*)` }).from(erpExpenses).where(and(...base, eq(erpExpenses.status, "paid"))),
  ]);
  return { open: Number(open[0]?.count ?? 0), overdue: Number(overdue[0]?.count ?? 0), paid: Number(paid[0]?.count ?? 0), total: Number(total[0]?.count ?? 0) };
}

export async function findExpenseById(database: typeof db, workspaceId: string, expenseId: string, lock = false): Promise<ExpenseRecord | undefined> {
  const query = database.select().from(erpExpenses).where(and(eq(erpExpenses.id, expenseId), eq(erpExpenses.workspaceId, workspaceId), lock ? isNull(erpExpenses.archivedAt) : undefined)).limit(1);
  const [row] = await (lock ? query.for("update") : query);
  return row;
}

export async function createExpenseRecord(database: typeof db, input: Omit<CreateExpenseInput, "amount"> & { amount: string; categoryName?: string | null; createdByMembershipId: string; vendorName?: string | null; workspaceId: string }): Promise<ExpenseRecord> {
  const [row] = await database.insert(erpExpenses).values({
    amount: input.amount, amountPaid: "0.00", balanceDue: input.amount, categoryId: input.categoryId || null, categoryName: input.categoryName || null,
    createdByMembershipId: input.createdByMembershipId, currency: input.currency, description: input.description, dueDate: input.dueDate ? new Date(input.dueDate) : null,
    issueDate: input.issueDate ? new Date(input.issueDate) : null, notes: input.notes || null, paymentMethod: input.paymentMethod || null,
    referenceNumber: input.referenceNumber || null, status: input.status, type: input.type, vendorId: input.vendorId || null, vendorName: input.vendorName || null, workspaceId: input.workspaceId,
  }).returning();
  return row!;
}

export async function updateExpenseRecord(database: typeof db, expenseId: string, workspaceId: string, input: Omit<UpdateExpenseInput, "amount" | "status"> & { amount?: string; balanceDue?: string; status?: string; categoryName?: string | null; vendorName?: string | null }): Promise<ExpenseRecord | undefined> {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (input.type !== undefined) values.type = input.type;
  if (input.status !== undefined) values.status = input.status;
  if (input.description !== undefined) values.description = input.description;
  if (input.vendorId !== undefined) values.vendorId = input.vendorId || null;
  if (input.vendorName !== undefined) values.vendorName = input.vendorName || null;
  if (input.categoryId !== undefined) values.categoryId = input.categoryId || null;
  if (input.categoryName !== undefined) values.categoryName = input.categoryName || null;
  if (input.amount !== undefined) values.amount = input.amount;
  if (input.balanceDue !== undefined) values.balanceDue = input.balanceDue;
  if (input.currency !== undefined) values.currency = input.currency;
  if (input.issueDate !== undefined) values.issueDate = input.issueDate ? new Date(input.issueDate) : null;
  if (input.dueDate !== undefined) values.dueDate = input.dueDate ? new Date(input.dueDate) : null;
  if (input.paymentMethod !== undefined) values.paymentMethod = input.paymentMethod || null;
  if (input.referenceNumber !== undefined) values.referenceNumber = input.referenceNumber || null;
  if (input.notes !== undefined) values.notes = input.notes || null;
  const [row] = await database.update(erpExpenses).set(values).where(and(eq(erpExpenses.id, expenseId), eq(erpExpenses.workspaceId, workspaceId))).returning();
  return row;
}

export async function archiveExpenseRecord(database: typeof db, expenseId: string, workspaceId: string): Promise<void> {
  await database.update(erpExpenses).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpExpenses.id, expenseId), eq(erpExpenses.workspaceId, workspaceId)));
}

export async function updateExpensePaymentRecord(database: typeof db, expenseId: string, workspaceId: string, input: { amountPaid: string; balanceDue: string; paidAt?: Date | null; paymentMethod?: string | null; referenceNumber?: string | null; status: string }): Promise<ExpenseRecord | undefined> {
  const [row] = await database.update(erpExpenses).set({ ...input, updatedAt: new Date() }).where(and(eq(erpExpenses.id, expenseId), eq(erpExpenses.workspaceId, workspaceId))).returning();
  return row;
}

export async function cancelExpenseRecord(database: typeof db, expenseId: string, workspaceId: string, reason: string): Promise<ExpenseRecord | undefined> {
  const [row] = await database.update(erpExpenses).set({ cancelReason: reason, canceledAt: new Date(), status: "canceled", balanceDue: "0.00", updatedAt: new Date() }).where(and(eq(erpExpenses.id, expenseId), eq(erpExpenses.workspaceId, workspaceId))).returning();
  return row;
}

export async function findCustomers(
  database: typeof db,
  workspaceId: string,
  filters: ListCustomersQuery,
): Promise<CustomerRecord[]> {
  const conditions = [
    eq(erpCustomers.workspaceId, workspaceId),
    isNull(erpCustomers.archivedAt),
  ];

  if (filters.search) {
    conditions.push(
      or(
        ilike(erpCustomers.displayName, `%${filters.search}%`),
        ilike(erpCustomers.primaryEmail, `%${filters.search}%`),
        ilike(erpCustomers.primaryPhone, `%${filters.search}%`),
        ilike(erpCustomers.taxId, `%${filters.search}%`),
      )!,
    );
  }

  if (filters.status && filters.status !== "archived") {
    conditions.push(eq(erpCustomers.status, filters.status));
  }

  if (filters.customerType) {
    conditions.push(eq(erpCustomers.customerType, filters.customerType));
  }

  return database
    .select()
    .from(erpCustomers)
    .where(and(...conditions))
    .orderBy(desc(erpCustomers.updatedAt))
    .limit(filters.limit)
    .offset((filters.page - 1) * filters.limit);
}

export async function countCustomers(
  database: typeof db,
  workspaceId: string,
  filters: ListCustomersQuery,
): Promise<number> {
  const conditions = [
    eq(erpCustomers.workspaceId, workspaceId),
    isNull(erpCustomers.archivedAt),
  ];

  if (filters.search) {
    conditions.push(
      or(
        ilike(erpCustomers.displayName, `%${filters.search}%`),
        ilike(erpCustomers.primaryEmail, `%${filters.search}%`),
        ilike(erpCustomers.primaryPhone, `%${filters.search}%`),
        ilike(erpCustomers.taxId, `%${filters.search}%`),
      )!,
    );
  }

  if (filters.status && filters.status !== "archived") {
    conditions.push(eq(erpCustomers.status, filters.status));
  }

  if (filters.customerType) {
    conditions.push(eq(erpCustomers.customerType, filters.customerType));
  }

  const [result] = await database
    .select({ count: sql<number>`count(*)` })
    .from(erpCustomers)
    .where(and(...conditions));

  return Number(result?.count ?? 0);
}

export async function countCustomersByStatus(
  database: typeof db,
  workspaceId: string,
): Promise<{ total: number; active: number; inactive: number }> {
  const [total, active, inactive] = await Promise.all([
    database
      .select({ count: sql<number>`count(*)` })
      .from(erpCustomers)
      .where(and(eq(erpCustomers.workspaceId, workspaceId), isNull(erpCustomers.archivedAt))),
    database
      .select({ count: sql<number>`count(*)` })
      .from(erpCustomers)
      .where(and(eq(erpCustomers.workspaceId, workspaceId), eq(erpCustomers.status, "active"), isNull(erpCustomers.archivedAt))),
    database
      .select({ count: sql<number>`count(*)` })
      .from(erpCustomers)
      .where(and(eq(erpCustomers.workspaceId, workspaceId), eq(erpCustomers.status, "inactive"), isNull(erpCustomers.archivedAt))),
  ]);

  return {
    total: Number(total[0]?.count ?? 0),
    active: Number(active[0]?.count ?? 0),
    inactive: Number(inactive[0]?.count ?? 0),
  };
}

export async function findCustomerById(
  database: typeof db,
  workspaceId: string,
  customerId: string,
): Promise<CustomerRecord | undefined> {
  const [row] = await database
    .select()
    .from(erpCustomers)
    .where(and(eq(erpCustomers.id, customerId), eq(erpCustomers.workspaceId, workspaceId)))
    .limit(1);

  return row;
}

export async function createCustomerRecord(
  database: typeof db,
  input: CreateCustomerInput & { workspaceId: string; ownerMembershipId: string },
): Promise<CustomerRecord> {
  const [row] = await database
    .insert(erpCustomers)
    .values({
      workspaceId: input.workspaceId,
      displayName: input.displayName,
      sector: input.sector || null,
      customerType: input.customerType,
      status: input.status,
      crmOrganizationId: input.crmOrganizationId || null,
      crmContactId: input.crmContactId || null,
      billingName: input.billingName || null,
      taxId: input.taxId || null,
      primaryEmail: input.primaryEmail || null,
      primaryPhone: input.primaryPhone || null,
      billingAddress: input.billingAddress || null,
      shippingAddress: input.shippingAddress || null,
      ownerMembershipId: input.ownerMembershipId,
      notes: input.notes || null,
      customFields: input.customFields ?? {},
    })
    .returning();

  return row!;
}

export async function updateCustomerRecord(
  database: typeof db,
  customerId: string,
  workspaceId: string,
  input: UpdateCustomerInput,
): Promise<CustomerRecord | undefined> {
  const values: Record<string, unknown> = { updatedAt: new Date() };

  if (input.displayName !== undefined) values.displayName = input.displayName;
  if (input.sector !== undefined) values.sector = input.sector || null;
  if (input.customerType !== undefined) values.customerType = input.customerType;
  if (input.status !== undefined) values.status = input.status;
  if (input.crmOrganizationId !== undefined) values.crmOrganizationId = input.crmOrganizationId || null;
  if (input.crmContactId !== undefined) values.crmContactId = input.crmContactId || null;
  if (input.billingName !== undefined) values.billingName = input.billingName || null;
  if (input.taxId !== undefined) values.taxId = input.taxId || null;
  if (input.primaryEmail !== undefined) values.primaryEmail = input.primaryEmail || null;
  if (input.primaryPhone !== undefined) values.primaryPhone = input.primaryPhone || null;
  if (input.billingAddress !== undefined) values.billingAddress = input.billingAddress || null;
  if (input.shippingAddress !== undefined) values.shippingAddress = input.shippingAddress || null;
  if (input.notes !== undefined) values.notes = input.notes || null;
  if (input.customFields !== undefined) values.customFields = input.customFields;

  const [row] = await database
    .update(erpCustomers)
    .set(values)
    .where(and(eq(erpCustomers.id, customerId), eq(erpCustomers.workspaceId, workspaceId)))
    .returning();

  return row;
}

export async function archiveCustomerRecord(
  database: typeof db,
  customerId: string,
  workspaceId: string,
): Promise<void> {
  await database
    .update(erpCustomers)
    .set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(erpCustomers.id, customerId), eq(erpCustomers.workspaceId, workspaceId)));
}

export async function findVendors(database: typeof db, workspaceId: string, filters: ListVendorsQuery): Promise<VendorRecord[]> {
  const conditions = [eq(erpVendors.workspaceId, workspaceId), isNull(erpVendors.archivedAt)];

  if (filters.search) {
    conditions.push(or(ilike(erpVendors.displayName, `%${filters.search}%`), ilike(erpVendors.primaryEmail, `%${filters.search}%`), ilike(erpVendors.primaryPhone, `%${filters.search}%`), ilike(erpVendors.taxId, `%${filters.search}%`))!);
  }

  if (filters.status && filters.status !== "archived") conditions.push(eq(erpVendors.status, filters.status));
  if (filters.vendorType) conditions.push(eq(erpVendors.vendorType, filters.vendorType));

  return database.select().from(erpVendors).where(and(...conditions)).orderBy(desc(erpVendors.updatedAt)).limit(filters.limit).offset((filters.page - 1) * filters.limit);
}

export async function countVendors(database: typeof db, workspaceId: string, filters: ListVendorsQuery): Promise<number> {
  const conditions = [eq(erpVendors.workspaceId, workspaceId), isNull(erpVendors.archivedAt)];

  if (filters.search) {
    conditions.push(or(ilike(erpVendors.displayName, `%${filters.search}%`), ilike(erpVendors.primaryEmail, `%${filters.search}%`), ilike(erpVendors.primaryPhone, `%${filters.search}%`), ilike(erpVendors.taxId, `%${filters.search}%`))!);
  }

  if (filters.status && filters.status !== "archived") conditions.push(eq(erpVendors.status, filters.status));
  if (filters.vendorType) conditions.push(eq(erpVendors.vendorType, filters.vendorType));

  const [result] = await database.select({ count: sql<number>`count(*)` }).from(erpVendors).where(and(...conditions));
  return Number(result?.count ?? 0);
}

export async function countVendorsByStatus(database: typeof db, workspaceId: string): Promise<{ total: number; active: number; inactive: number }> {
  const [total, active, inactive] = await Promise.all([
    database.select({ count: sql<number>`count(*)` }).from(erpVendors).where(and(eq(erpVendors.workspaceId, workspaceId), isNull(erpVendors.archivedAt))),
    database.select({ count: sql<number>`count(*)` }).from(erpVendors).where(and(eq(erpVendors.workspaceId, workspaceId), eq(erpVendors.status, "active"), isNull(erpVendors.archivedAt))),
    database.select({ count: sql<number>`count(*)` }).from(erpVendors).where(and(eq(erpVendors.workspaceId, workspaceId), eq(erpVendors.status, "inactive"), isNull(erpVendors.archivedAt))),
  ]);

  return { total: Number(total[0]?.count ?? 0), active: Number(active[0]?.count ?? 0), inactive: Number(inactive[0]?.count ?? 0) };
}

export async function findVendorById(database: typeof db, workspaceId: string, vendorId: string): Promise<VendorRecord | undefined> {
  const [row] = await database.select().from(erpVendors).where(and(eq(erpVendors.id, vendorId), eq(erpVendors.workspaceId, workspaceId))).limit(1);
  return row;
}

export async function createVendorRecord(database: typeof db, input: CreateVendorInput & { workspaceId: string; ownerMembershipId: string }): Promise<VendorRecord> {
  const [row] = await database
    .insert(erpVendors)
    .values({
      workspaceId: input.workspaceId,
      displayName: input.displayName,
      sector: input.sector || null,
      vendorType: input.vendorType,
      status: input.status,
      crmOrganizationId: input.crmOrganizationId || null,
      crmContactId: input.crmContactId || null,
      legalName: input.legalName || null,
      taxId: input.taxId || null,
      primaryEmail: input.primaryEmail || null,
      primaryPhone: input.primaryPhone || null,
      billingAddress: input.billingAddress || null,
      ownerMembershipId: input.ownerMembershipId,
      notes: input.notes || null,
      customFields: input.customFields ?? {},
    })
    .returning();

  return row!;
}

export async function updateVendorRecord(database: typeof db, vendorId: string, workspaceId: string, input: UpdateVendorInput): Promise<VendorRecord | undefined> {
  const values: Record<string, unknown> = { updatedAt: new Date() };

  if (input.displayName !== undefined) values.displayName = input.displayName;
  if (input.sector !== undefined) values.sector = input.sector || null;
  if (input.vendorType !== undefined) values.vendorType = input.vendorType;
  if (input.status !== undefined) values.status = input.status;
  if (input.crmOrganizationId !== undefined) values.crmOrganizationId = input.crmOrganizationId || null;
  if (input.crmContactId !== undefined) values.crmContactId = input.crmContactId || null;
  if (input.legalName !== undefined) values.legalName = input.legalName || null;
  if (input.taxId !== undefined) values.taxId = input.taxId || null;
  if (input.primaryEmail !== undefined) values.primaryEmail = input.primaryEmail || null;
  if (input.primaryPhone !== undefined) values.primaryPhone = input.primaryPhone || null;
  if (input.billingAddress !== undefined) values.billingAddress = input.billingAddress || null;
  if (input.notes !== undefined) values.notes = input.notes || null;
  if (input.customFields !== undefined) values.customFields = input.customFields;

  const [row] = await database.update(erpVendors).set(values).where(and(eq(erpVendors.id, vendorId), eq(erpVendors.workspaceId, workspaceId))).returning();
  return row;
}

export async function archiveVendorRecord(database: typeof db, vendorId: string, workspaceId: string): Promise<void> {
  await database.update(erpVendors).set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpVendors.id, vendorId), eq(erpVendors.workspaceId, workspaceId)));
}

export async function findItems(database: typeof db, workspaceId: string, filters: ListItemsQuery): Promise<ItemRecord[]> {
  const conditions = [eq(erpItems.workspaceId, workspaceId), isNull(erpItems.archivedAt)];
  if (filters.search) conditions.push(or(ilike(erpItems.name, `%${filters.search}%`), ilike(erpItems.sku, `%${filters.search}%`), ilike(erpItems.category, `%${filters.search}%`), ilike(erpItems.barcode, `%${filters.search}%`))!);
  if (filters.status && filters.status !== "archived") conditions.push(eq(erpItems.status, filters.status));
  if (filters.itemType) conditions.push(eq(erpItems.itemType, filters.itemType));
  return database.select().from(erpItems).where(and(...conditions)).orderBy(desc(erpItems.updatedAt)).limit(filters.limit).offset((filters.page - 1) * filters.limit);
}

export type ItemCategoryRecord = typeof erpItemCategories.$inferSelect;

export async function findItemCategories(database: typeof db, workspaceId: string, search?: string): Promise<ItemCategoryRecord[]> {
  const conditions = [eq(erpItemCategories.workspaceId, workspaceId), isNull(erpItemCategories.archivedAt)];
  if (search) conditions.push(ilike(erpItemCategories.name, `%${search}%`));
  return database
    .select()
    .from(erpItemCategories)
    .where(and(...conditions))
    .orderBy(desc(erpItemCategories.updatedAt))
    .limit(100);
}

export async function findItemCategoryById(database: typeof db, workspaceId: string, categoryId: string): Promise<ItemCategoryRecord | undefined> {
  const [row] = await database.select().from(erpItemCategories).where(and(eq(erpItemCategories.id, categoryId), eq(erpItemCategories.workspaceId, workspaceId))).limit(1);
  return row;
}

export async function createItemCategoryRecord(database: typeof db, input: { name: string; color?: string | null; workspaceId: string }): Promise<ItemCategoryRecord> {
  const [row] = await database
    .insert(erpItemCategories)
    .values({
      workspaceId: input.workspaceId,
      name: input.name.trim().replace(/\s+/g, " ").replace(/^./, (l) => l.toUpperCase()),
      color: input.color || null,
    })
    .returning();
  return row!;
}

export async function updateItemCategoryRecord(database: typeof db, categoryId: string, workspaceId: string, input: { name?: string; color?: string | null }): Promise<ItemCategoryRecord | undefined> {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) values.name = input.name.trim().replace(/\s+/g, " ").replace(/^./, (l) => l.toUpperCase());
  if (input.color !== undefined) values.color = input.color || null;
  const [row] = await database.update(erpItemCategories).set(values).where(and(eq(erpItemCategories.id, categoryId), eq(erpItemCategories.workspaceId, workspaceId))).returning();
  return row;
}

export async function archiveItemCategoryRecord(database: typeof db, categoryId: string, workspaceId: string): Promise<void> {
  await database.update(erpItemCategories).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpItemCategories.id, categoryId), eq(erpItemCategories.workspaceId, workspaceId)));
}

export async function countItems(database: typeof db, workspaceId: string, filters: ListItemsQuery): Promise<number> {
  const conditions = [eq(erpItems.workspaceId, workspaceId), isNull(erpItems.archivedAt)];
  if (filters.search) conditions.push(or(ilike(erpItems.name, `%${filters.search}%`), ilike(erpItems.sku, `%${filters.search}%`), ilike(erpItems.category, `%${filters.search}%`), ilike(erpItems.barcode, `%${filters.search}%`))!);
  if (filters.status && filters.status !== "archived") conditions.push(eq(erpItems.status, filters.status));
  if (filters.itemType) conditions.push(eq(erpItems.itemType, filters.itemType));
  const [result] = await database.select({ count: sql<number>`count(*)` }).from(erpItems).where(and(...conditions));
  return Number(result?.count ?? 0);
}

export async function countItemsByType(database: typeof db, workspaceId: string): Promise<{ total: number; products: number; services: number }> {
  const [total, products, services] = await Promise.all([
    database.select({ count: sql<number>`count(*)` }).from(erpItems).where(and(eq(erpItems.workspaceId, workspaceId), isNull(erpItems.archivedAt))),
    database.select({ count: sql<number>`count(*)` }).from(erpItems).where(and(eq(erpItems.workspaceId, workspaceId), eq(erpItems.itemType, "product"), isNull(erpItems.archivedAt))),
    database.select({ count: sql<number>`count(*)` }).from(erpItems).where(and(eq(erpItems.workspaceId, workspaceId), eq(erpItems.itemType, "service"), isNull(erpItems.archivedAt))),
  ]);
  return { total: Number(total[0]?.count ?? 0), products: Number(products[0]?.count ?? 0), services: Number(services[0]?.count ?? 0) };
}

export async function findItemById(database: typeof db, workspaceId: string, itemId: string): Promise<ItemRecord | undefined> {
  const [row] = await database.select().from(erpItems).where(and(eq(erpItems.id, itemId), eq(erpItems.workspaceId, workspaceId))).limit(1);
  return row;
}

export async function findDocumentItemIds(database: typeof db, workspaceId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await database.select({ id: erpItems.id }).from(erpItems).where(and(eq(erpItems.workspaceId, workspaceId), inArray(erpItems.id, ids), isNull(erpItems.archivedAt)));
  return rows.map((row) => row.id);
}

export async function findItemBySku(database: typeof db, workspaceId: string, sku: string, excludeItemId?: string): Promise<ItemRecord | undefined> {
  const conditions = [eq(erpItems.workspaceId, workspaceId), eq(erpItems.sku, sku), isNull(erpItems.archivedAt)];
  if (excludeItemId) conditions.push(sql`${erpItems.id} <> ${excludeItemId}`);
  const [row] = await database.select().from(erpItems).where(and(...conditions)).limit(1);
  return row;
}

export async function getHighestSkuSequence(database: typeof db, workspaceId: string, prefix: "P" | "S"): Promise<number> {
  const [row] = await database
    .select({ value: sql<number>`coalesce(max(cast(substring(${erpItems.sku} from 3) as integer)), 0)` })
    .from(erpItems)
    .where(and(eq(erpItems.workspaceId, workspaceId), sql`${erpItems.sku} ~ ${`^${prefix}-[0-9]+$`}`));
  return Number(row?.value ?? 0);
}

function money(value: number | "" | undefined): string | null {
  return typeof value === "number" ? value.toFixed(2) : null;
}

export async function createItemRecord(database: typeof db, input: CreateItemInput & { workspaceId: string }): Promise<ItemRecord> {
  const [row] = await database
    .insert(erpItems)
    .values({
      workspaceId: input.workspaceId,
      name: input.name,
      itemType: input.itemType,
      status: input.status,
      sku: input.sku || null,
      description: input.description || null,
      category: input.category || null,
      unit: input.unit,
      salesPrice: money(input.salesPrice),
      costPrice: money(input.costPrice),
      currency: input.currency,
      trackInventory: input.itemType === "product" ? input.trackInventory : false,
      reorderPoint: typeof input.reorderPoint === "number" ? input.reorderPoint : null,
      barcode: input.barcode || null,
      customFields: input.customFields ?? {},
    })
    .returning();
  return row!;
}

export async function updateItemRecord(database: typeof db, itemId: string, workspaceId: string, input: UpdateItemInput): Promise<ItemRecord | undefined> {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) values.name = input.name;
  if (input.itemType !== undefined) values.itemType = input.itemType;
  if (input.status !== undefined) values.status = input.status;
  if (input.sku !== undefined) values.sku = input.sku || null;
  if (input.description !== undefined) values.description = input.description || null;
  if (input.category !== undefined) values.category = input.category || null;
  if (input.unit !== undefined) values.unit = input.unit;
  if (input.salesPrice !== undefined) values.salesPrice = money(input.salesPrice);
  if (input.costPrice !== undefined) values.costPrice = money(input.costPrice);
  if (input.currency !== undefined) values.currency = input.currency;
  if (input.trackInventory !== undefined) values.trackInventory = input.itemType === "service" ? false : input.trackInventory;
  if (input.itemType === "service") values.trackInventory = false;
  if (input.reorderPoint !== undefined) values.reorderPoint = typeof input.reorderPoint === "number" ? input.reorderPoint : null;
  if (input.barcode !== undefined) values.barcode = input.barcode || null;
  if (input.customFields !== undefined) values.customFields = input.customFields;
  const [row] = await database.update(erpItems).set(values).where(and(eq(erpItems.id, itemId), eq(erpItems.workspaceId, workspaceId))).returning();
  return row;
}

export async function archiveItemRecord(database: typeof db, itemId: string, workspaceId: string): Promise<void> {
  await database.update(erpItems).set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpItems.id, itemId), eq(erpItems.workspaceId, workspaceId)));
}

// --- Inventory ---

export type BalanceRecord = typeof erpInventoryBalance.$inferSelect;
export type MovementRecord = typeof erpInventoryMovements.$inferSelect;

export async function findInventoryItems(database: typeof db, workspaceId: string, filters: { search?: string; page: number; limit: number }) {
  const conditions: SQL[] = [eq(erpItems.workspaceId, workspaceId), eq(erpItems.trackInventory, true), isNull(erpItems.archivedAt)];
  if (filters.search) conditions.push(or(ilike(erpItems.name, `%${filters.search}%`), ilike(erpItems.sku, `%${filters.search}%`))!);

  const rows = await database
    .select({ item: erpItems, balance: erpInventoryBalance })
    .from(erpItems)
    .leftJoin(erpInventoryBalance, and(eq(erpInventoryBalance.itemId, erpItems.id), eq(erpInventoryBalance.workspaceId, workspaceId)))
    .where(and(...conditions))
    .orderBy(desc(erpItems.updatedAt))
    .limit(filters.limit)
    .offset((filters.page - 1) * filters.limit);

  return rows.map((row) => ({
    item: row.item,
    quantity: row.balance?.quantity ?? 0,
  }));
}

export async function countInventoryItems(database: typeof db, workspaceId: string, filters: { search?: string }) {
  const conditions: SQL[] = [eq(erpItems.workspaceId, workspaceId), eq(erpItems.trackInventory, true), isNull(erpItems.archivedAt)];
  if (filters.search) conditions.push(or(ilike(erpItems.name, `%${filters.search}%`), ilike(erpItems.sku, `%${filters.search}%`))!);
  const [result] = await database.select({ count: sql<number>`count(*)` }).from(erpItems).where(and(...conditions));
  return Number(result?.count ?? 0);
}

export async function getInventoryBalance(database: typeof db, workspaceId: string, itemId: string): Promise<number> {
  const [row] = await database.select({ quantity: erpInventoryBalance.quantity }).from(erpInventoryBalance).where(and(eq(erpInventoryBalance.workspaceId, workspaceId), eq(erpInventoryBalance.itemId, itemId))).limit(1);
  return row?.quantity ?? 0;
}

export async function upsertInventoryBalance(database: typeof db, workspaceId: string, itemId: string, quantity: number): Promise<void> {
  await database
    .insert(erpInventoryBalance)
    .values({ workspaceId, itemId, quantity })
    .onConflictDoUpdate({ target: [erpInventoryBalance.workspaceId, erpInventoryBalance.itemId], set: { quantity, updatedAt: new Date() } });
}

export async function createMovementRecord(database: typeof db, input: { workspaceId: string; itemId: string; type: string; quantity: number; balanceBefore: number; balanceAfter: number; notes?: string | null; createdByMembershipId: string }): Promise<MovementRecord> {
  const [row] = await database
    .insert(erpInventoryMovements)
    .values({
      workspaceId: input.workspaceId,
      itemId: input.itemId,
      type: input.type,
      quantity: input.quantity,
      balanceBefore: input.balanceBefore,
      balanceAfter: input.balanceAfter,
      notes: input.notes || null,
      createdByMembershipId: input.createdByMembershipId,
    })
    .returning();
  return row!;
}

export async function findRecentMovements(database: typeof db, workspaceId: string, limit = 10): Promise<MovementRecord[]> {
  return database
    .select()
    .from(erpInventoryMovements)
    .where(eq(erpInventoryMovements.workspaceId, workspaceId))
    .orderBy(desc(erpInventoryMovements.createdAt))
    .limit(limit);
}

// --- Quotes ---

export type QuoteRecord = typeof erpQuotes.$inferSelect;
export type QuoteItemRecord = typeof erpQuoteItems.$inferSelect;

export async function findQuotes(database: typeof db, workspaceId: string, filters: { search?: string; status?: string; customerId?: string; page: number; limit: number }) {
  const conditions: SQL[] = [eq(erpQuotes.workspaceId, workspaceId), isNull(erpQuotes.archivedAt)];
  if (filters.status) conditions.push(eq(erpQuotes.status, filters.status));
  if (filters.customerId) conditions.push(eq(erpQuotes.customerId, filters.customerId));
  if (filters.search) conditions.push(or(ilike(erpQuotes.number, `%${filters.search}%`), ilike(erpQuotes.customerName, `%${filters.search}%`))!);

  const rows = await database
    .select()
    .from(erpQuotes)
    .where(and(...conditions))
    .orderBy(desc(erpQuotes.createdAt))
    .limit(filters.limit)
    .offset((filters.page - 1) * filters.limit);

  if (rows.length === 0) return rows;

  const quoteIds = rows.map((q) => q.id);
  const items = await database.select().from(erpQuoteItems).where(inArray(erpQuoteItems.quoteId, quoteIds)).orderBy(erpQuoteItems.sortOrder);

  return rows.map((quote) => ({ ...quote, lines: items.filter((item) => item.quoteId === quote.id) }));
}

export async function countQuotes(database: typeof db, workspaceId: string, filters: { search?: string; status?: string; customerId?: string }) {
  const conditions: SQL[] = [eq(erpQuotes.workspaceId, workspaceId), isNull(erpQuotes.archivedAt)];
  if (filters.status) conditions.push(eq(erpQuotes.status, filters.status));
  if (filters.customerId) conditions.push(eq(erpQuotes.customerId, filters.customerId));
  if (filters.search) conditions.push(or(ilike(erpQuotes.number, `%${filters.search}%`), ilike(erpQuotes.customerName, `%${filters.search}%`))!);
  const [result] = await database.select({ count: sql<number>`count(*)` }).from(erpQuotes).where(and(...conditions));
  return Number(result?.count ?? 0);
}

export async function findQuoteById(database: typeof db, workspaceId: string, quoteId: string, lock = false) {
  const query = database.select().from(erpQuotes).where(and(eq(erpQuotes.id, quoteId), eq(erpQuotes.workspaceId, workspaceId), lock ? isNull(erpQuotes.archivedAt) : undefined)).limit(1);
  const [row] = await (lock ? query.for("update") : query);
  if (!row) return undefined;
  const lines = await database.select().from(erpQuoteItems).where(eq(erpQuoteItems.quoteId, quoteId)).orderBy(erpQuoteItems.sortOrder);
  return { ...row, lines };
}

export async function getQuoteNumberSequence(database: typeof db, workspaceId: string): Promise<number> {
  const [row] = await database
    .select({ value: sql<string>`coalesce(max(cast(substring(${erpQuotes.number} from 5) as bigint)), 0)` })
    .from(erpQuotes)
    .where(and(eq(erpQuotes.workspaceId, workspaceId), sql`${erpQuotes.number} ~ '^ORC-[0-9]+$'`));
  return Number(row?.value ?? 0);
}

export async function insertQuoteRecord(database: typeof db, input: { workspaceId: string; number: string; customerId: string; customerName?: string | null; subtotal: string; discountTotal: string; taxTotal: string; total: string; currency: string; notes?: string | null; terms?: string | null; createdByMembershipId: string }) {
  const [row] = await database.insert(erpQuotes).values({
    workspaceId: input.workspaceId,
    number: input.number,
    customerId: input.customerId,
    customerName: input.customerName || null,
    subtotal: input.subtotal,
    discountTotal: input.discountTotal,
    taxTotal: input.taxTotal,
    total: input.total,
    currency: input.currency,
    notes: input.notes || null,
    terms: input.terms || null,
    createdByMembershipId: input.createdByMembershipId,
  }).returning();
  return row!;
}

export async function insertQuoteItemRecords(database: typeof db, quoteId: string, lines: Array<{ itemId?: string | null; lineType: string; name: string; description?: string | null; quantity: number; unitPrice: string; discountAmount: string; discountPercent: string; subtotal: string; total: string; sortOrder: number }>) {
  if (lines.length === 0) return;
  await database.insert(erpQuoteItems).values(lines.map((line) => ({ ...line, quoteId, itemId: line.itemId || null })));
}

export async function updateQuoteRecord(database: typeof db, quoteId: string, workspaceId: string, input: { status?: string; customerId?: string; customerName?: string | null; subtotal?: string; discountTotal?: string; taxTotal?: string; total?: string; currency?: string; notes?: string | null; terms?: string | null; issuedAt?: Date | null; acceptedAt?: Date | null; rejectedAt?: Date | null; rejectedReason?: string | null; canceledAt?: Date | null }) {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (input.status) values.status = input.status;
  if (input.customerId) values.customerId = input.customerId;
  if (input.customerName !== undefined) values.customerName = input.customerName;
  if (input.subtotal) values.subtotal = input.subtotal;
  if (input.discountTotal) values.discountTotal = input.discountTotal;
  if (input.taxTotal) values.taxTotal = input.taxTotal;
  if (input.total) values.total = input.total;
  if (input.currency) values.currency = input.currency;
  if (input.notes !== undefined) values.notes = input.notes;
  if (input.terms !== undefined) values.terms = input.terms;
  if (input.issuedAt !== undefined) values.issuedAt = input.issuedAt;
  if (input.acceptedAt !== undefined) values.acceptedAt = input.acceptedAt;
  if (input.rejectedAt !== undefined) values.rejectedAt = input.rejectedAt;
  if (input.rejectedReason !== undefined) values.rejectedReason = input.rejectedReason;
  if (input.canceledAt !== undefined) values.canceledAt = input.canceledAt;
  const [row] = await database.update(erpQuotes).set(values).where(and(eq(erpQuotes.id, quoteId), eq(erpQuotes.workspaceId, workspaceId))).returning();
  return row;
}

export async function deleteQuoteItemRecords(database: typeof db, quoteId: string) {
  await database.delete(erpQuoteItems).where(eq(erpQuoteItems.quoteId, quoteId));
}

export async function archiveQuoteRecord(database: typeof db, quoteId: string, workspaceId: string) {
  await database.update(erpQuotes).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpQuotes.id, quoteId), eq(erpQuotes.workspaceId, workspaceId)));
}

// --- Orders ---

export type OrderRecord = typeof erpOrders.$inferSelect;
export type OrderItemRecord = typeof erpOrderItems.$inferSelect;

export async function findOrders(database: typeof db, workspaceId: string, filters: { search?: string; status?: string; customerId?: string; page: number; limit: number }) {
  const conditions: SQL[] = [eq(erpOrders.workspaceId, workspaceId), isNull(erpOrders.archivedAt)];
  if (filters.status) conditions.push(eq(erpOrders.status, filters.status));
  if (filters.customerId) conditions.push(eq(erpOrders.customerId, filters.customerId));
  if (filters.search) conditions.push(or(ilike(erpOrders.number, `%${filters.search}%`), ilike(erpOrders.customerName, `%${filters.search}%`))!);

  const rows = await database.select().from(erpOrders).where(and(...conditions)).orderBy(desc(erpOrders.createdAt)).limit(filters.limit).offset((filters.page - 1) * filters.limit);
  if (rows.length === 0) return rows;

  const orderIds = rows.map((o) => o.id);
  const items = await database.select().from(erpOrderItems).where(inArray(erpOrderItems.orderId, orderIds)).orderBy(erpOrderItems.sortOrder);
  return rows.map((order) => ({ ...order, lines: items.filter((item) => item.orderId === order.id) }));
}

export async function countOrders(database: typeof db, workspaceId: string, filters: { search?: string; status?: string; customerId?: string }) {
  const conditions: SQL[] = [eq(erpOrders.workspaceId, workspaceId), isNull(erpOrders.archivedAt)];
  if (filters.status) conditions.push(eq(erpOrders.status, filters.status));
  if (filters.customerId) conditions.push(eq(erpOrders.customerId, filters.customerId));
  if (filters.search) conditions.push(or(ilike(erpOrders.number, `%${filters.search}%`), ilike(erpOrders.customerName, `%${filters.search}%`))!);
  const [result] = await database.select({ count: sql<number>`count(*)` }).from(erpOrders).where(and(...conditions));
  return Number(result?.count ?? 0);
}

export async function findOrderById(database: typeof db, workspaceId: string, orderId: string, lock = false) {
  const query = database.select().from(erpOrders).where(and(eq(erpOrders.id, orderId), eq(erpOrders.workspaceId, workspaceId), lock ? isNull(erpOrders.archivedAt) : undefined)).limit(1);
  const [row] = await (lock ? query.for("update") : query);
  if (!row) return undefined;
  const lines = await database.select().from(erpOrderItems).where(eq(erpOrderItems.orderId, orderId)).orderBy(erpOrderItems.sortOrder);
  return { ...row, lines };
}

export async function getOrderNumberSequence(database: typeof db, workspaceId: string): Promise<number> {
  const [row] = await database
    .select({ value: sql<string>`coalesce(max(cast(substring(${erpOrders.number} from 5) as bigint)), 0)` })
    .from(erpOrders)
    .where(and(eq(erpOrders.workspaceId, workspaceId), sql`${erpOrders.number} ~ '^PED-[0-9]+$'`));
  return Number(row?.value ?? 0);
}

export async function insertOrderRecord(database: typeof db, input: { workspaceId: string; number: string; customerId: string; customerName?: string | null; quoteId?: string | null; subtotal: string; discountTotal: string; taxTotal: string; total: string; currency: string; notes?: string | null; terms?: string | null; createdByMembershipId: string }) {
  const [row] = await database.insert(erpOrders).values({
    workspaceId: input.workspaceId,
    number: input.number,
    customerId: input.customerId,
    customerName: input.customerName || null,
    quoteId: input.quoteId || null,
    subtotal: input.subtotal,
    discountTotal: input.discountTotal,
    taxTotal: input.taxTotal,
    total: input.total,
    currency: input.currency,
    notes: input.notes || null,
    terms: input.terms || null,
    createdByMembershipId: input.createdByMembershipId,
  }).returning();
  return row!;
}

export async function insertOrderItemRecords(database: typeof db, orderId: string, lines: Array<{ itemId?: string | null; lineType: string; name: string; description?: string | null; quantity: number; unitPrice: string; discountAmount: string; discountPercent: string; subtotal: string; total: string; sortOrder: number }>) {
  if (lines.length === 0) return;
  await database.insert(erpOrderItems).values(lines.map((line) => ({ ...line, orderId, itemId: line.itemId || null })));
}

export async function updateOrderRecord(database: typeof db, orderId: string, workspaceId: string, input: { status?: string; subtotal?: string; discountTotal?: string; taxTotal?: string; total?: string; notes?: string | null; terms?: string | null; confirmedAt?: Date | null; fulfilledAt?: Date | null; canceledAt?: Date | null }) {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (input.status) values.status = input.status;
  if (input.subtotal !== undefined) values.subtotal = input.subtotal;
  if (input.discountTotal !== undefined) values.discountTotal = input.discountTotal;
  if (input.taxTotal !== undefined) values.taxTotal = input.taxTotal;
  if (input.total !== undefined) values.total = input.total;
  if (input.notes !== undefined) values.notes = input.notes;
  if (input.terms !== undefined) values.terms = input.terms;
  if (input.confirmedAt !== undefined) values.confirmedAt = input.confirmedAt;
  if (input.fulfilledAt !== undefined) values.fulfilledAt = input.fulfilledAt;
  if (input.canceledAt !== undefined) values.canceledAt = input.canceledAt;
  const [row] = await database.update(erpOrders).set(values).where(and(eq(erpOrders.id, orderId), eq(erpOrders.workspaceId, workspaceId))).returning();
  return row;
}

export async function deleteOrderItemRecords(database: typeof db, orderId: string) {
  await database.delete(erpOrderItems).where(eq(erpOrderItems.orderId, orderId));
}

export async function archiveOrderRecord(database: typeof db, orderId: string, workspaceId: string) {
  await database.update(erpOrders).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpOrders.id, orderId), eq(erpOrders.workspaceId, workspaceId)));
}

// --- Invoices & Payments ---

export type InvoiceRecord = typeof erpInvoices.$inferSelect;
export type PaymentRecord = typeof erpPayments.$inferSelect;

export async function findInvoices(database: typeof db, workspaceId: string, filters: { search?: string; status?: string; customerId?: string; page: number; limit: number }) {
  const conditions: SQL[] = [eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt)];
  if (filters.status) conditions.push(eq(erpInvoices.status, filters.status));
  if (filters.customerId) conditions.push(eq(erpInvoices.customerId, filters.customerId));
  if (filters.search) conditions.push(or(ilike(erpInvoices.number, `%${filters.search}%`), ilike(erpInvoices.customerName, `%${filters.search}%`))!);
  const rows = await database.select().from(erpInvoices).where(and(...conditions)).orderBy(desc(erpInvoices.createdAt)).limit(filters.limit).offset((filters.page - 1) * filters.limit);
  if (rows.length === 0) return rows;
  const invoiceIds = rows.map((inv) => inv.id);
  const [items, payments] = await Promise.all([
    database.select().from(erpInvoiceItems).where(inArray(erpInvoiceItems.invoiceId, invoiceIds)).orderBy(erpInvoiceItems.sortOrder),
    database.select().from(erpPayments).where(and(eq(erpPayments.workspaceId, workspaceId), inArray(erpPayments.invoiceId, invoiceIds))).orderBy(desc(erpPayments.createdAt)),
  ]);
  return rows.map((invoice) => ({ ...invoice, lines: items.filter((i) => i.invoiceId === invoice.id), payments: payments.filter((p) => p.invoiceId === invoice.id) }));
}

export async function countInvoices(database: typeof db, workspaceId: string, filters: { search?: string; status?: string; customerId?: string }) {
  const conditions: SQL[] = [eq(erpInvoices.workspaceId, workspaceId), isNull(erpInvoices.archivedAt)];
  if (filters.status) conditions.push(eq(erpInvoices.status, filters.status));
  if (filters.customerId) conditions.push(eq(erpInvoices.customerId, filters.customerId));
  if (filters.search) conditions.push(or(ilike(erpInvoices.number, `%${filters.search}%`), ilike(erpInvoices.customerName, `%${filters.search}%`))!);
  const [result] = await database.select({ count: sql<number>`count(*)` }).from(erpInvoices).where(and(...conditions));
  return Number(result?.count ?? 0);
}

export async function findInvoiceById(database: typeof db, workspaceId: string, invoiceId: string, lock = false) {
  const query = database.select().from(erpInvoices).where(and(eq(erpInvoices.id, invoiceId), eq(erpInvoices.workspaceId, workspaceId), lock ? isNull(erpInvoices.archivedAt) : undefined)).limit(1);
  const [row] = await (lock ? query.for("update") : query);
  if (!row) return undefined;
  const [lines, payments] = await Promise.all([
    database.select().from(erpInvoiceItems).where(eq(erpInvoiceItems.invoiceId, invoiceId)).orderBy(erpInvoiceItems.sortOrder),
    database.select().from(erpPayments).where(and(eq(erpPayments.workspaceId, workspaceId), eq(erpPayments.invoiceId, invoiceId))).orderBy(desc(erpPayments.createdAt)),
  ]);
  return { ...row, lines, payments };
}

export async function getInvoiceNumberSequence(database: typeof db, workspaceId: string): Promise<number> {
  const [row] = await database.select({ value: sql<string>`coalesce(max(cast(substring(${erpInvoices.number} from 5) as bigint)), 0)` }).from(erpInvoices).where(and(eq(erpInvoices.workspaceId, workspaceId), sql`${erpInvoices.number} ~ '^INV-[0-9]+$'`));
  return Number(row?.value ?? 0);
}

export async function insertInvoiceRecord(database: typeof db, input: { workspaceId: string; number: string; customerId: string; customerName?: string | null; orderId?: string | null; subtotal: string; discountTotal: string; total: string; currency: string; dueDate?: Date | null; notes?: string | null; terms?: string | null; createdByMembershipId: string }) {
  const [row] = await database.insert(erpInvoices).values({
    workspaceId: input.workspaceId, number: input.number, customerId: input.customerId, customerName: input.customerName || null,
    orderId: input.orderId || null, subtotal: input.subtotal, discountTotal: input.discountTotal, taxTotal: "0",
    total: input.total, balanceDue: input.total, currency: input.currency,
    dueDate: input.dueDate || null, notes: input.notes || null, terms: input.terms || null,
    createdByMembershipId: input.createdByMembershipId,
  }).returning();
  return row!;
}

export async function insertInvoiceItemRecords(database: typeof db, invoiceId: string, lines: Array<{ itemId?: string | null; lineType: string; name: string; description?: string | null; quantity: number; unitPrice: string; discountAmount: string; discountPercent: string; subtotal: string; total: string; sortOrder: number }>) {
  if (lines.length === 0) return;
  await database.insert(erpInvoiceItems).values(lines.map((line) => ({ ...line, invoiceId, itemId: line.itemId || null })));
}

export async function updateInvoiceRecord(database: typeof db, invoiceId: string, workspaceId: string, input: { status?: string; amountPaid?: string; balanceDue?: string; dueDate?: Date | null; notes?: string | null; terms?: string | null; issuedAt?: Date | null; voidedAt?: Date | null; voidReason?: string | null; paidAt?: Date | null }) {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (input.status) values.status = input.status;
  if (input.amountPaid) values.amountPaid = input.amountPaid;
  if (input.balanceDue) values.balanceDue = input.balanceDue;
  if (input.dueDate !== undefined) values.dueDate = input.dueDate;
  if (input.notes !== undefined) values.notes = input.notes;
  if (input.terms !== undefined) values.terms = input.terms;
  if (input.issuedAt !== undefined) values.issuedAt = input.issuedAt;
  if (input.voidedAt !== undefined) values.voidedAt = input.voidedAt;
  if (input.voidReason !== undefined) values.voidReason = input.voidReason;
  if (input.paidAt !== undefined) values.paidAt = input.paidAt;
  const [row] = await database.update(erpInvoices).set(values).where(and(eq(erpInvoices.id, invoiceId), eq(erpInvoices.workspaceId, workspaceId))).returning();
  return row;
}

export async function insertPaymentRecord(database: typeof db, input: { workspaceId: string; invoiceId: string; amount: string; method: string; reference?: string | null; notes?: string | null; paymentDate?: Date; createdByMembershipId: string }) {
  const [row] = await database.insert(erpPayments).values({
    workspaceId: input.workspaceId, invoiceId: input.invoiceId, amount: input.amount, method: input.method,
    reference: input.reference || null, notes: input.notes || null,
    paymentDate: input.paymentDate ?? new Date(), createdByMembershipId: input.createdByMembershipId,
  }).returning();
  return row!;
}

export async function findPaymentById(database: typeof db, workspaceId: string, paymentId: string, lock = false): Promise<PaymentRecord | undefined> {
  const query = database
    .select()
    .from(erpPayments)
    .where(and(eq(erpPayments.id, paymentId), eq(erpPayments.workspaceId, workspaceId)))
    .limit(1);
  const [row] = await (lock ? query.for("update") : query);
  return row;
}

export async function sumRecordedPaymentsForInvoice(database: typeof db, workspaceId: string, invoiceId: string): Promise<string> {
  const [result] = await database
    .select({ total: sql<string>`coalesce(sum(${erpPayments.amount}), 0)` })
    .from(erpPayments)
    .where(and(eq(erpPayments.workspaceId, workspaceId), eq(erpPayments.invoiceId, invoiceId), eq(erpPayments.status, "recorded")));
  return result?.total ?? "0.00";
}

export async function voidPaymentRecord(database: typeof db, workspaceId: string, paymentId: string) {
  const [row] = await database
    .update(erpPayments)
    .set({ status: "void", voidedAt: new Date() })
    .where(and(eq(erpPayments.id, paymentId), eq(erpPayments.workspaceId, workspaceId)))
    .returning();
  return row;
}

export async function archiveInvoiceRecord(database: typeof db, invoiceId: string, workspaceId: string) {
  await database.update(erpInvoices).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(erpInvoices.id, invoiceId), eq(erpInvoices.workspaceId, workspaceId)));
}
