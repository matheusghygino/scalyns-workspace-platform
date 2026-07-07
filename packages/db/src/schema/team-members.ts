import { timestamp, uniqueIndex, uuid, boolean, pgTable } from "drizzle-orm/pg-core";

import { teams } from "./teams.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const teamMembers = pgTable(
  "team_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => workspaceMemberships.id, { onDelete: "cascade" }),
    isManager: boolean("is_manager").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    teamMembershipUnique: uniqueIndex("team_members_team_id_membership_id_unique").on(table.teamId, table.membershipId),
  }),
);
