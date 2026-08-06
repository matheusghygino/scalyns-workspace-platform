import { boolean, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspaces.js";

export const erpSettings = pgTable(
  "erp_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    companyLegalName: text("company_legal_name"),
    companyDisplayName: text("company_display_name"),
    taxId: text("tax_id"),
    billingEmail: text("billing_email"),
    phone: text("phone"),
    address: text("address"),
    defaultCurrency: text("default_currency").notNull().default("BRL"),
    quotePrefix: text("quote_prefix").notNull().default("ORC"),
    orderPrefix: text("order_prefix").notNull().default("PED"),
    invoicePrefix: text("invoice_prefix").notNull().default("INV"),
    nextQuoteNumber: integer("next_quote_number").notNull().default(1),
    nextOrderNumber: integer("next_order_number").notNull().default(1),
    nextInvoiceNumber: integer("next_invoice_number").notNull().default(1),
    defaultPaymentTerms: text("default_payment_terms").notNull().default("due_on_receipt"),
    defaultInvoiceNotes: text("default_invoice_notes"),
    defaultInvoiceFooter: text("default_invoice_footer"),
    defaultDueDays: integer("default_due_days").notNull().default(0),
    allowNegativeStock: boolean("allow_negative_stock").notNull().default(false),
    automaticStockMovement: text("automatic_stock_movement").notNull().default("manual_only"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    workspaceUnique: uniqueIndex("erp_settings_workspace_unique").on(table.workspaceId),
  }),
);
