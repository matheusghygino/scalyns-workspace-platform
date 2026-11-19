import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { invitations } from "./invitations.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

/**
 * Per-member access to a product application. Workspace is the shared Core and is
 * intentionally not represented here. Revoked rows are kept for audit/backfill safety.
 */
export const membershipAppGrants = pgTable(
  "membership_app_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id").notNull().references(() => workspaceMemberships.id, { onDelete: "cascade" }),
    appKey: text("app_key").notNull(),
    source: text("source").default("admin").notNull(),
    grantedByMembershipId: uuid("granted_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    invitationId: uuid("invitation_id").references(() => invitations.id, { onDelete: "set null" }),
    grantedAt: timestamp("granted_at", { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => ({
    membershipAppUnique: uniqueIndex("membership_app_grants_membership_app_unique").on(table.workspaceId, table.membershipId, table.appKey),
    membershipIndex: index("membership_app_grants_membership_index").on(table.workspaceId, table.membershipId),
  }),
);

/** Invitation app snapshots are immutable: changing a role later never broadens an issued link. */
export type MembershipAppGrant = typeof membershipAppGrants.$inferSelect;
