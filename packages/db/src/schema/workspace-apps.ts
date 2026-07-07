import { pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";

export const workspaceApps = pgTable(
  "workspace_apps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    appKey: text("app_key").notNull(),
    status: text("status").default("enabled").notNull(),
    enabledAt: timestamp("enabled_at", { withTimezone: true }).defaultNow().notNull(),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceAppKeyUnique: uniqueIndex("workspace_apps_workspace_id_app_key_unique").on(table.workspaceId, table.appKey),
  }),
);
