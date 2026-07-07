import { timestamp, uniqueIndex, uuid, text, pgTable } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";

export const teams = pgTable(
  "teams",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceNameUnique: uniqueIndex("teams_workspace_id_name_unique").on(table.workspaceId, table.name),
  }),
);
