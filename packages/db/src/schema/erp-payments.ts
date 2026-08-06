import { index, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { erpInvoices } from "./erp-invoices.js";
import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";

export const erpPayments = pgTable(
  "erp_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id").notNull().references(() => erpInvoices.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull().default("0"),
    method: text("method").notNull().default("bank_transfer"),
    reference: text("reference"),
    notes: text("notes"),
    status: text("status").notNull().default("recorded"),
    paymentDate: timestamp("payment_date", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    invoiceIndex: index("erp_payments_invoice_index").on(table.invoiceId),
  }),
);
