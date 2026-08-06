import { integer, pgTable, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { erpItems } from "./erp-items.js";
import { workspaces } from "./workspaces.js";

export const erpInventoryBalance = pgTable(
  "erp_inventory_balance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull().references(() => erpItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    workspaceItemUnique: uniqueIndex("erp_inventory_balance_workspace_item_unique").on(table.workspaceId, table.itemId),
  }),
);
