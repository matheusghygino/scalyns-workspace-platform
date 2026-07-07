import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";

export const activityTags = pgTable(
  "activity_tags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").default("#64748b").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceNameIndex: index("activity_tags_workspace_name_index").on(table.workspaceId, table.name),
    workspaceNameUnique: uniqueIndex("activity_tags_workspace_name_unique").on(table.workspaceId, table.name),
  }),
);
