import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const automationFlows = pgTable(
  "automation_flows",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").default("draft").notNull(),
    triggerType: text("trigger_type").notNull(),
    triggerConfig: jsonb("trigger_config").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    conditions: jsonb("conditions").$type<Array<Record<string, unknown>>>().default(sql`'[]'::jsonb`).notNull(),
    actions: jsonb("actions").$type<Array<Record<string, unknown>>>().default(sql`'[]'::jsonb`).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("automation_flows_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
    triggerIndex: index("automation_flows_trigger_index").on(table.workspaceId, table.triggerType),
  }),
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id").references(() => automationFlows.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: uuid("resource_id"),
    status: text("status").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    output: jsonb("output").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    automationCreatedIndex: index("automation_runs_automation_created_index").on(table.automationId, table.createdAt),
    workspaceCreatedIndex: index("automation_runs_workspace_created_index").on(table.workspaceId, table.createdAt),
  }),
);

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    secret: text("secret"),
    eventTypes: jsonb("event_types").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceEnabledIndex: index("webhook_endpoints_workspace_enabled_index").on(table.workspaceId, table.enabled, table.archivedAt),
  }),
);

export const automationEventLogs = pgTable(
  "automation_event_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: uuid("resource_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    source: text("source").default("crm").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceEventCreatedIndex: index("automation_event_logs_workspace_event_created_index").on(table.workspaceId, table.eventType, table.createdAt),
  }),
);
