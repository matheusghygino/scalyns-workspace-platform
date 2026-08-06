import { boolean, integer, jsonb, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspaces.js";

export const erpItems = pgTable("erp_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  itemType: text("item_type").notNull().default("product"),
  status: text("status").notNull().default("active"),
  sku: text("sku"),
  description: text("description"),
  category: text("category"),
  unit: text("unit").notNull().default("each"),
  salesPrice: numeric("sales_price", { precision: 14, scale: 2 }),
  costPrice: numeric("cost_price", { precision: 14, scale: 2 }),
  currency: text("currency").notNull().default("BRL"),
  trackInventory: boolean("track_inventory").notNull().default(false),
  reorderPoint: integer("reorder_point"),
  barcode: text("barcode"),
  customFields: jsonb("custom_fields").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});
