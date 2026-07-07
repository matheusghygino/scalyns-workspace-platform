import { timestamp, uniqueIndex, uuid, pgTable } from "drizzle-orm/pg-core";

import { membershipStatus, visibilityScope } from "./enums.js";
import { roles } from "./roles.js";
import { users } from "./users.js";
import { workspaces } from "./workspaces.js";

export const workspaceMemberships = pgTable(
  "workspace_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    status: membershipStatus("status").default("active").notNull(),
    visibilityScope: visibilityScope("visibility_scope").default("self").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceUserUnique: uniqueIndex("workspace_memberships_workspace_id_user_id_unique").on(
      table.workspaceId,
      table.userId,
    ),
  }),
);
