import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const fieldDefinitions = pgTable(
  "field_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    dataType: text("data_type").notNull(),
    isRequired: boolean("is_required").default(false).notNull(),
    isSystem: boolean("is_system").default(false).notNull(),
    isFilterable: boolean("is_filterable").default(false).notNull(),
    isSearchable: boolean("is_searchable").default(false).notNull(),
    defaultValue: jsonb("default_value").$type<unknown>(),
    options: jsonb("options").$type<unknown>().default(sql`'[]'::jsonb`).notNull(),
    validationRules: jsonb("validation_rules").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    visibilityRules: jsonb("visibility_rules").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    order: integer("order").default(0).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceEntityKeyUnique: uniqueIndex("field_definitions_workspace_entity_key_unique").on(table.workspaceId, table.entityType, table.key),
    entityIndex: index("field_definitions_workspace_entity_type_index").on(table.workspaceId, table.entityType),
  }),
);
