import { sql } from "drizzle-orm";
import { index, jsonb, timestamp, uuid, text, pgTable } from "drizzle-orm/pg-core";

import { users } from "./users.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorMembershipId: uuid("actor_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: uuid("resource_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceCreatedAtIndex: index("audit_logs_workspace_id_created_at_index").on(table.workspaceId, table.createdAt),
    actorUserCreatedAtIndex: index("audit_logs_actor_user_id_created_at_index").on(table.actorUserId, table.createdAt),
    resourceIndex: index("audit_logs_resource_type_resource_id_index").on(table.resourceType, table.resourceId),
  }),
);
