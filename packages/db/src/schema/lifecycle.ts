import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";

export const lifecycleConfigs = pgTable("lifecycle_configs", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "cascade" }),
  inactiveDays: text("inactive_days").notNull().default("90"),
  cadenceToleranceDays: text("cadence_tolerance_days").notNull().default("7"),
  thresholds: jsonb("thresholds").$type<Record<string, unknown>>().default({}).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
