import { index, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { erpCustomers } from "./erp-customers.js";
import { erpQuotes } from "./erp-quotes.js";
import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";

export const erpOrders = pgTable(
  "erp_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    number: text("number").notNull(),
    status: text("status").notNull().default("draft"),
    customerId: uuid("customer_id").notNull().references(() => erpCustomers.id, { onDelete: "restrict" }),
    customerName: text("customer_name"),
    quoteId: uuid("quote_id").references(() => erpQuotes.id, { onDelete: "set null" }),
    subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull().default("0"),
    discountTotal: numeric("discount_total", { precision: 14, scale: 2 }).notNull().default("0"),
    taxTotal: numeric("tax_total", { precision: 14, scale: 2 }).notNull().default("0"),
    total: numeric("total", { precision: 14, scale: 2 }).notNull().default("0"),
    currency: text("currency").notNull().default("BRL"),
    notes: text("notes"),
    terms: text("terms"),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    fulfilledAt: timestamp("fulfilled_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("erp_orders_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
  }),
);
