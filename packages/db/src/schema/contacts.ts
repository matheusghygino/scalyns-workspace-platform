import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { organizations } from "./organizations.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    fullName: text("full_name"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    primaryEmail: text("primary_email"),
    primaryPhone: text("primary_phone"),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    ownerMembershipId: uuid("owner_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceIdentity: uniqueIndex("contacts_workspace_id_unique").on(table.workspaceId, table.id),
    workspaceArchivedIndex: index("contacts_workspace_id_archived_at_index").on(table.workspaceId, table.archivedAt),
    workspaceEmailIndex: index("contacts_workspace_id_primary_email_index").on(table.workspaceId, table.primaryEmail),
    workspaceNameIndex: index("contacts_workspace_id_full_name_index").on(table.workspaceId, table.fullName),
    ownerIndex: index("contacts_owner_membership_id_index").on(table.ownerMembershipId),
    organizationIndex: index("contacts_organization_id_index").on(table.organizationId),
  }),
);
