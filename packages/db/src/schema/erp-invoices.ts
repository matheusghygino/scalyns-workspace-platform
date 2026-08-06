import { boolean, index, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { erpCustomers } from "./erp-customers.js";
import { erpOrders } from "./erp-orders.js";
import { erpQuotes } from "./erp-quotes.js";
import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";

export const erpInvoices = pgTable(
  "erp_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    number: text("number").notNull(),
    status: text("status").notNull().default("draft"),
    customerId: uuid("customer_id").notNull().references(() => erpCustomers.id, { onDelete: "restrict" }),
    customerName: text("customer_name"),
    orderId: uuid("order_id").references(() => erpOrders.id, { onDelete: "set null" }),
    quoteId: uuid("quote_id").references(() => erpQuotes.id, { onDelete: "set null" }),
    billingName: text("billing_name"),
    billingEmail: text("billing_email"),
    billingAddress: text("billing_address"),
    subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull().default("0"),
    discountTotal: numeric("discount_total", { precision: 14, scale: 2 }).notNull().default("0"),
    taxTotal: numeric("tax_total", { precision: 14, scale: 2 }).notNull().default("0"),
    total: numeric("total", { precision: 14, scale: 2 }).notNull().default("0"),
    amountPaid: numeric("amount_paid", { precision: 14, scale: 2 }).notNull().default("0"),
    balanceDue: numeric("balance_due", { precision: 14, scale: 2 }).notNull().default("0"),
    currency: text("currency").notNull().default("BRL"),
    notes: text("notes"),
    terms: text("terms"),
    issueDate: timestamp("issue_date", { withTimezone: true }),
    dueDate: timestamp("due_date", { withTimezone: true }),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("erp_invoices_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
    dueDateIndex: index("erp_invoices_workspace_duedate_index").on(table.workspaceId, table.dueDate),
  }),
);
