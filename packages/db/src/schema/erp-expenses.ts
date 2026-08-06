import { index, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { erpExpenseCategories } from "./erp-expense-categories.js";
import { erpVendors } from "./erp-vendors.js";
import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";

export const erpExpenses = pgTable(
  "erp_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("expense"),
    status: text("status").notNull().default("open"),
    description: text("description").notNull(),
    vendorId: uuid("vendor_id").references(() => erpVendors.id, { onDelete: "set null" }),
    vendorName: text("vendor_name"),
    categoryId: uuid("category_id").references(() => erpExpenseCategories.id, { onDelete: "set null" }),
    categoryName: text("category_name"),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull().default("0"),
    amountPaid: numeric("amount_paid", { precision: 14, scale: 2 }).notNull().default("0"),
    balanceDue: numeric("balance_due", { precision: 14, scale: 2 }).notNull().default("0"),
    currency: text("currency").notNull().default("BRL"),
    issueDate: timestamp("issue_date", { withTimezone: true }),
    dueDate: timestamp("due_date", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paymentMethod: text("payment_method"),
    referenceNumber: text("reference_number"),
    notes: text("notes"),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("erp_expenses_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
    dueDateIndex: index("erp_expenses_workspace_duedate_index").on(table.workspaceId, table.dueDate),
  }),
);
