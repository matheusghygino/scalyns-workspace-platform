import { sql } from "drizzle-orm";
import { timestamp, uniqueIndex, uuid, text, boolean, pgTable } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    isSystem: boolean("is_system").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    globalKeyUnique: uniqueIndex("roles_global_key_unique").on(table.key).where(sql`${table.workspaceId} is null`),
    workspaceKeyUnique: uniqueIndex("roles_workspace_id_key_unique")
      .on(table.workspaceId, table.key)
      .where(sql`${table.workspaceId} is not null`),
  }),
);
