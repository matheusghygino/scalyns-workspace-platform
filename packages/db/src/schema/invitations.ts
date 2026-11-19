import { index, jsonb, timestamp, uniqueIndex, uuid, text, pgTable } from "drizzle-orm/pg-core";

import { invitationStatus, visibilityScope } from "./enums.js";
import { roles } from "./roles.js";
import { teams } from "./teams.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    visibilityScope: visibilityScope("visibility_scope").default("self").notNull(),
    appKeys: jsonb("app_keys").$type<string[]>().default([]).notNull(),
    sourceApp: text("source_app").default("workspace").notNull(),
    status: invitationStatus("status").default("pending").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdByMembershipId: uuid("created_by_membership_id")
      .notNull()
      .references(() => workspaceMemberships.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    tokenHashUnique: uniqueIndex("invitations_token_hash_unique").on(table.tokenHash),
    workspaceEmailIndex: index("invitations_workspace_id_email_index").on(table.workspaceId, table.email),
  }),
);
