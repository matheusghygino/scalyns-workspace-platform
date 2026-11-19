import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { teams } from "./teams.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const pipelines = pgTable(
  "pipelines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    key: text("key").notNull(),
    purpose: text("purpose").$type<"sales" | "customers" | "reactivation">().default("sales").notNull(),
    description: text("description"),
    color: text("color"),
    icon: text("icon"),
    isDefault: boolean("is_default").default(false).notNull(),
    visibility: text("visibility").$type<"workspace" | "team" | "personal">().default("personal").notNull(),
    ownerMembershipId: uuid("owner_membership_id"),
    teamId: uuid("team_id"),
    legacyAccess: boolean("legacy_access").default(false).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceArchivedIndex: index("pipelines_workspace_id_archived_at_index").on(table.workspaceId, table.archivedAt),
    workspaceKeyUnique: uniqueIndex("pipelines_workspace_id_key_unique").on(table.workspaceId, table.key),
    workspaceIdUnique: uniqueIndex("pipelines_workspace_id_id_unique").on(table.workspaceId, table.id),
    audienceIndex: index("pipelines_workspace_audience_index").on(table.workspaceId, table.visibility, table.teamId, table.ownerMembershipId, table.archivedAt),
    audienceCheck: check("pipelines_audience_check", sql`${table.visibility} in ('workspace', 'team', 'personal') and (${table.legacyAccess} or ${table.ownerMembershipId} is not null) and ((${table.visibility} = 'team' and ${table.teamId} is not null) or (${table.visibility} <> 'team' and ${table.teamId} is null))`),
    ownerTenantFk: foreignKey({ name: "pipelines_owner_tenant_fk", columns: [table.workspaceId, table.ownerMembershipId], foreignColumns: [workspaceMemberships.workspaceId, workspaceMemberships.id] }),
    teamTenantFk: foreignKey({ name: "pipelines_team_tenant_fk", columns: [table.workspaceId, table.teamId], foreignColumns: [teams.workspaceId, teams.id] }),
    workspaceDefaultUnique: uniqueIndex("pipelines_workspace_default_unique").on(table.workspaceId).where(sql`${table.isDefault} and ${table.visibility} = 'workspace' and ${table.archivedAt} is null`),
    teamDefaultUnique: uniqueIndex("pipelines_team_default_unique").on(table.workspaceId, table.teamId).where(sql`${table.isDefault} and ${table.visibility} = 'team' and ${table.archivedAt} is null`),
    personalDefaultUnique: uniqueIndex("pipelines_personal_default_unique").on(table.workspaceId, table.ownerMembershipId).where(sql`${table.isDefault} and ${table.visibility} = 'personal' and ${table.archivedAt} is null`),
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
