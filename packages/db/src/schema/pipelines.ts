import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const pipelines = pgTable(
  "pipelines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    key: text("key").notNull(),
    description: text("description"),
    color: text("color"),
    icon: text("icon"),
    isDefault: boolean("is_default").default(false).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceArchivedIndex: index("pipelines_workspace_id_archived_at_index").on(table.workspaceId, table.archivedAt),
    workspaceKeyUnique: uniqueIndex("pipelines_workspace_id_key_unique").on(table.workspaceId, table.key),
  }),
);

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    pipelineId: uuid("pipeline_id").notNull().references(() => pipelines.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    key: text("key").notNull(),
    color: text("color"),
    order: integer("order").notNull(),
    type: text("type").default("open").notNull(),
    isProtected: boolean("is_protected").default(false).notNull(),
    probability: integer("probability"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    pipelineKeyUnique: uniqueIndex("pipeline_stages_pipeline_id_key_unique").on(table.pipelineId, table.key),
    workspacePipelineArchivedIndex: index("pipeline_stages_workspace_pipeline_archived_index").on(table.workspaceId, table.pipelineId, table.archivedAt),
  }),
);
