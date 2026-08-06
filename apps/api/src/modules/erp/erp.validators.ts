import { z } from "zod";

const customerStatuses = ["active", "inactive", "archived"] as const;
const customerTypes = ["person", "company"] as const;
const vendorStatuses = ["active", "inactive", "archived"] as const;
const vendorTypes = ["person", "company"] as const;
const itemStatuses = ["active", "inactive", "archived"] as const;
const itemTypes = ["product", "service"] as const;
const expenseTypes = ["expense", "bill"] as const;
const expenseStatuses = ["draft", "open", "partially_paid", "paid", "overdue", "canceled"] as const;
const erpReportKeys = ["revenue", "receivables", "payables", "expenses", "inventory", "sales_by_customer", "sales_by_item"] as const;

export function sanitizeSku(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-")
    .toUpperCase();
}

const customerBaseSchema = z.object({
  displayName: z.string().min(1, "display_name_required"),
  customerType: z.enum(customerTypes).default("company"),
  status: z.enum(customerStatuses).default("active"),
  crmOrganizationId: z.string().uuid().optional().or(z.literal("")),
  crmContactId: z.string().uuid().optional().or(z.literal("")),
  billingName: z.string().optional().or(z.literal("")),
  taxId: z.string().optional().or(z.literal("")),
  primaryEmail: z.string().email().transform((v) => v.toLowerCase()).optional().or(z.literal("")),
  primaryPhone: z.string().optional().or(z.literal("")),
  billingAddress: z.string().optional().or(z.literal("")),
  shippingAddress: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
  customFields: z.record(z.unknown()).default({}),
});

export const createCustomerSchema = customerBaseSchema;

export const updateCustomerSchema = customerBaseSchema.partial().extend({
  customFields: z.record(z.unknown()).optional(),
});

export const listCustomersQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(customerStatuses).optional(),
  customerType: z.enum(customerTypes).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

const vendorBaseSchema = z.object({
  displayName: z.string().min(1, "display_name_required"),
  vendorType: z.enum(vendorTypes).default("company"),
  status: z.enum(vendorStatuses).default("active"),
  crmOrganizationId: z.string().uuid().optional().or(z.literal("")),
  crmContactId: z.string().uuid().optional().or(z.literal("")),
  legalName: z.string().optional().or(z.literal("")),
  taxId: z.string().optional().or(z.literal("")),
  primaryEmail: z.string().email().transform((v) => v.toLowerCase()).optional().or(z.literal("")),
  primaryPhone: z.string().optional().or(z.literal("")),
  billingAddress: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
  customFields: z.record(z.unknown()).default({}),
});

export const createVendorSchema = vendorBaseSchema;

export const updateVendorSchema = vendorBaseSchema.partial().extend({
  customFields: z.record(z.unknown()).optional(),
});

export const listVendorsQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(vendorStatuses).optional(),
  vendorType: z.enum(vendorTypes).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

const itemBaseSchema = z.object({
  name: z.string().min(1, "name_required"),
  itemType: z.enum(itemTypes).default("product"),
  status: z.enum(itemStatuses).default("active"),
  sku: z.string().transform(sanitizeSku).optional().or(z.literal("")),
  description: z.string().optional().or(z.literal("")),
  category: z.string().optional().or(z.literal("")),
  unit: z.string().min(1).default("each"),
  salesPrice: z.coerce.number().min(0).optional().or(z.literal("")),
  costPrice: z.coerce.number().min(0).optional().or(z.literal("")),
  currency: z.string().min(3).default("BRL"),
  trackInventory: z.boolean().default(false),
  reorderPoint: z.coerce.number().int().min(0).optional().or(z.literal("")),
  barcode: z.string().optional().or(z.literal("")),
  customFields: z.record(z.unknown()).default({}),
});

export const createItemSchema = itemBaseSchema.transform((value) => ({
  ...value,
  trackInventory: value.itemType === "product" ? value.trackInventory : false,
}));

export const updateItemSchema = itemBaseSchema.partial().extend({
  customFields: z.record(z.unknown()).optional(),
}).transform((value) => ({
  ...value,
  trackInventory: value.itemType === "service" ? false : value.trackInventory,
}));

export const listItemsQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(itemStatuses).optional(),
  itemType: z.enum(itemTypes).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

export const checkSkuQuerySchema = z.object({
  excludeItemId: z.string().uuid().optional(),
  sku: z.string().min(1).transform(sanitizeSku),
});

export const nextSkuQuerySchema = z.object({
  itemType: z.enum(itemTypes).default("product"),
});

export const inventoryMovementType = z.enum(["in", "out", "adjustment"]);

export const createInventoryMovementSchema = z.object({
  itemId: z.string().uuid(),
  type: inventoryMovementType,
  quantity: z.coerce.number().int().positive("quantity_must_be_positive"),
  notes: z.string().optional().or(z.literal("")),
});

export const listInventoryQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(["ok", "low", "out"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

const quoteStatuses = ["draft", "sent", "accepted", "rejected", "expired", "canceled"] as const;

export const quoteLineItemSchema = z.object({
  itemId: z.string().uuid().optional().or(z.literal("")),
  lineType: z.enum(["product", "service", "custom"]).default("product"),
  name: z.string().min(1, "name_required"),
  description: z.string().optional().or(z.literal("")),
  quantity: z.coerce.number().int().positive().default(1),
  unitPrice: z.coerce.number().min(0).default(0),
  discountAmount: z.coerce.number().min(0).default(0),
  discountPercent: z.coerce.number().min(0).max(100).default(0),
  sortOrder: z.coerce.number().int().min(0).default(0),
});

export const createQuoteSchema = z.object({
  customerId: z.string().uuid(),
  currency: z.string().min(3).default("BRL"),
  notes: z.string().optional().or(z.literal("")),
  terms: z.string().optional().or(z.literal("")),
  lines: z.array(quoteLineItemSchema).min(1, "at_least_one_line"),
});

export const updateQuoteSchema = z.object({
  customerId: z.string().uuid().optional(),
  currency: z.string().min(3).optional(),
  notes: z.string().optional().or(z.literal("")),
  terms: z.string().optional().or(z.literal("")),
  lines: z.array(quoteLineItemSchema).min(1).optional(),
});

export const listQuotesQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(quoteStatuses).optional(),
  customerId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

export const rejectQuoteSchema = z.object({
  reason: z.string().min(1, "reason_required"),
});

const orderStatuses = ["draft", "confirmed", "in_progress", "fulfilled", "partially_invoiced", "invoiced", "canceled"] as const;

export const createOrderSchema = z.object({
  customerId: z.string().uuid(),
  quoteId: z.string().uuid().optional().or(z.literal("")),
  currency: z.string().min(3).default("BRL"),
  notes: z.string().optional().or(z.literal("")),
  terms: z.string().optional().or(z.literal("")),
  lines: z.array(quoteLineItemSchema).min(1, "at_least_one_line"),
});

export const updateOrderSchema = z.object({
  notes: z.string().optional().or(z.literal("")),
  terms: z.string().optional().or(z.literal("")),
  lines: z.array(quoteLineItemSchema).min(1).optional(),
});

export const listOrdersQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(orderStatuses).optional(),
  customerId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

const invoiceStatuses = ["draft", "issued", "partially_paid", "paid", "overdue", "void"] as const;

export const createInvoiceSchema = z.object({
  customerId: z.string().uuid(),
  orderId: z.string().uuid().optional().or(z.literal("")),
  currency: z.string().min(3).default("BRL"),
  dueDate: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
  terms: z.string().optional().or(z.literal("")),
  lines: z.array(quoteLineItemSchema).min(1, "at_least_one_line"),
});

export const updateInvoiceSchema = z.object({
  dueDate: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
  terms: z.string().optional().or(z.literal("")),
});

export const listInvoicesQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(invoiceStatuses).optional(),
  customerId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

export const recordPaymentSchema = z.object({
  amount: z.coerce.number().positive("amount_must_be_positive"),
  method: z.enum(["cash", "bank_transfer", "credit_card", "debit_card", "check", "pix", "other"]).default("bank_transfer"),
  reference: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
  paymentDate: z.string().optional(),
});

export const voidInvoiceSchema = z.object({
  reason: z.string().min(1, "reason_required"),
});

export const createItemCategorySchema = z.object({
  name: z.string().min(1, "name_required"),
  color: z.string().optional().or(z.literal("")),
});

export const updateItemCategorySchema = z.object({
  name: z.string().min(1).optional(),
  color: z.string().optional().or(z.literal("")).or(z.null()),
});

export const updateErpSettingsSchema = z.object({
  companyLegalName: z.string().optional().or(z.literal("")),
  companyDisplayName: z.string().optional().or(z.literal("")),
  taxId: z.string().optional().or(z.literal("")),
  billingEmail: z.string().email().transform((v) => v.toLowerCase()).optional().or(z.literal("")),
  phone: z.string().optional().or(z.literal("")),
  address: z.string().optional().or(z.literal("")),
  defaultCurrency: z.string().min(3).max(3).transform((v) => v.toUpperCase()).default("BRL"),
  quotePrefix: z.string().min(1).max(12).transform((v) => v.trim().toUpperCase()).default("ORC"),
  orderPrefix: z.string().min(1).max(12).transform((v) => v.trim().toUpperCase()).default("PED"),
  invoicePrefix: z.string().min(1).max(12).transform((v) => v.trim().toUpperCase()).default("INV"),
  nextQuoteNumber: z.coerce.number().int().positive().default(1),
  nextOrderNumber: z.coerce.number().int().positive().default(1),
  nextInvoiceNumber: z.coerce.number().int().positive().default(1),
  defaultPaymentTerms: z.enum(["due_on_receipt", "net_7", "net_15", "net_30", "custom"]).default("due_on_receipt"),
  defaultInvoiceNotes: z.string().optional().or(z.literal("")),
  defaultInvoiceFooter: z.string().optional().or(z.literal("")),
  defaultDueDays: z.coerce.number().int().min(0).max(365).default(0),
  allowNegativeStock: z.boolean().default(false),
  automaticStockMovement: z.enum(["manual_only", "on_order_fulfilled", "on_invoice_issued"]).default("manual_only"),
}).partial();

export const erpReportQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  report: z.enum(erpReportKeys).default("revenue"),
});

const expenseBaseSchema = z.object({
  type: z.enum(expenseTypes).default("expense"),
  status: z.enum(["draft", "open"]).default("open"),
  description: z.string().min(1, "description_required"),
  vendorId: z.string().uuid().optional().or(z.literal("")),
  categoryId: z.string().uuid().optional().or(z.literal("")),
  amount: z.coerce.number().positive("amount_must_be_positive"),
  currency: z.string().min(3).max(3).transform((v) => v.toUpperCase()).default("BRL"),
  issueDate: z.string().optional().or(z.literal("")),
  dueDate: z.string().optional().or(z.literal("")),
  paymentMethod: z.enum(["cash", "bank_transfer", "credit_card", "debit_card", "check", "pix", "other"]).optional(),
  referenceNumber: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
});

export const createExpenseSchema = expenseBaseSchema;
export const updateExpenseSchema = expenseBaseSchema.partial();

export const listExpensesQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(expenseStatuses).optional(),
  type: z.enum(expenseTypes).optional(),
  vendorId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

export const payExpenseSchema = z.object({
  amount: z.coerce.number().positive("amount_must_be_positive"),
  paymentMethod: z.enum(["cash", "bank_transfer", "credit_card", "debit_card", "check", "pix", "other"]).default("bank_transfer"),
  referenceNumber: z.string().optional().or(z.literal("")),
  paidAt: z.string().optional().or(z.literal("")),
});

export const cancelExpenseSchema = z.object({ reason: z.string().min(1, "reason_required") });

export const createExpenseCategorySchema = z.object({
  name: z.string().min(1, "name_required"),
  color: z.string().optional().or(z.literal("")),
});

export const updateExpenseCategorySchema = z.object({
  name: z.string().min(1).optional(),
  color: z.string().optional().or(z.literal("")).or(z.null()),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;
export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export type UpdateQuoteInput = z.infer<typeof updateQuoteSchema>;
export type ListQuotesQuery = z.infer<typeof listQuotesQuerySchema>;
export type QuoteLineItemInput = z.infer<typeof quoteLineItemSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type VoidInvoiceInput = z.infer<typeof voidInvoiceSchema>;
export type CreateVendorInput = z.infer<typeof createVendorSchema>;
export type UpdateVendorInput = z.infer<typeof updateVendorSchema>;
export type ListVendorsQuery = z.infer<typeof listVendorsQuerySchema>;
export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;
export type CheckSkuQuery = z.infer<typeof checkSkuQuerySchema>;
export type NextSkuQuery = z.infer<typeof nextSkuQuerySchema>;
export type UpdateErpSettingsInput = z.infer<typeof updateErpSettingsSchema>;
export type ErpReportQuery = z.infer<typeof erpReportQuerySchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;
export type PayExpenseInput = z.infer<typeof payExpenseSchema>;
