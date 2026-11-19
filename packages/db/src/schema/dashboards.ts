import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const dashboards = pgTable(
  "dashboards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    visibility: text("visibility").$type<"workspace" | "personal">().default("workspace").notNull(),
    ownerMembershipId: uuid("owner_membership_id").references(() => workspaceMemberships.id, { onDelete: "cascade" }),
    isDefault: boolean("is_default").default(false).notNull(),
    templateVersion: integer("template_version").default(0).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    defaultUnique: uniqueIndex("dashboards_workspace_default_unique").on(table.workspaceId).where(sql`${table.isDefault} = true and ${table.archivedAt} is null`),
    workspaceArchivedIndex: index("dashboards_workspace_archived_index").on(table.workspaceId, table.archivedAt),
    workspaceSlugUnique: uniqueIndex("dashboards_workspace_slug_unique").on(table.workspaceId, table.slug),
    ownerIndex: index("dashboards_workspace_owner_index").on(table.workspaceId, table.ownerMembershipId, table.archivedAt),
  }),
);

export const dashboardWidgets = pgTable(
  "dashboard_widgets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    dashboardId: uuid("dashboard_id").notNull().references(() => dashboards.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    metricKey: text("metric_key").notNull(),
    datasetKey: text("dataset_key").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    position: jsonb("position").$type<Record<string, unknown>>().default(sql`'{"order":0}'::jsonb`).notNull(),
    size: jsonb("size").$type<Record<string, unknown>>().default(sql`'{"cols":3,"rows":1}'::jsonb`).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    dashboardIndex: index("dashboard_widgets_dashboard_index").on(table.workspaceId, table.dashboardId, table.archivedAt),
    datasetMetricIndex: index("dashboard_widgets_dataset_metric_index").on(table.datasetKey, table.metricKey),
  }),
);
