import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { erpItems } from "./erp-items.js";
import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";

export const erpInventoryMovements = pgTable(
  "erp_inventory_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull().references(() => erpItems.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    quantity: integer("quantity").notNull(),
    balanceBefore: integer("balance_before").notNull().default(0),
    balanceAfter: integer("balance_after").notNull().default(0),
    notes: text("notes"),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    workspaceItemIndex: index("erp_inventory_movements_workspace_item_index").on(table.workspaceId, table.itemId),
    createdAtIndex: index("erp_inventory_movements_created_at_index").on(table.workspaceId, table.createdAt),
  }),
);
