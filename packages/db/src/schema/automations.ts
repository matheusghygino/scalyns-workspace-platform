import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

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
    version: integer("version").default(1).notNull(),
    definition: jsonb("definition").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    runAsMembershipId: uuid("run_as_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("automation_flows_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
    triggerIndex: index("automation_flows_trigger_index").on(table.workspaceId, table.triggerType),
    scheduleIndex: index("automation_flows_schedule_index").on(table.status, table.triggerType, table.nextRunAt),
  }),
);

export const automationEvents = pgTable(
  "automation_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: uuid("resource_id"),
    dedupeKey: text("dedupe_key").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    depth: integer("depth").default(0).notNull(),
    causationRunId: uuid("causation_run_id"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => ({
    dedupeUnique: uniqueIndex("automation_events_workspace_type_dedupe_unique").on(table.workspaceId, table.type, table.dedupeKey),
    workspaceCreatedIndex: index("automation_events_workspace_created_index").on(table.workspaceId, table.receivedAt),
  }),
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id").references(() => automationFlows.id, { onDelete: "set null" }),
    eventId: uuid("event_id").references(() => automationEvents.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: uuid("resource_id"),
    status: text("status").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    output: jsonb("output").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    error: text("error"),
    flowVersion: integer("flow_version").default(1).notNull(),
    definitionSnapshot: jsonb("definition_snapshot").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    runAsMembershipId: uuid("run_as_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    dedupeKey: text("dedupe_key"),
    correlationId: uuid("correlation_id").defaultRandom().notNull(),
    causationRunId: uuid("causation_run_id"),
    depth: integer("depth").default(0).notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(3).notNull(),
    progress: jsonb("progress").$type<{ nextStepIndex?: number }>().default({}).notNull(),
    runAfter: timestamp("run_after", { withTimezone: true }).defaultNow().notNull(),
    resumeAt: timestamp("resume_at", { withTimezone: true }),
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    automationCreatedIndex: index("automation_runs_automation_created_index").on(table.automationId, table.createdAt),
    workspaceCreatedIndex: index("automation_runs_workspace_created_index").on(table.workspaceId, table.createdAt),
    queueIndex: index("automation_runs_queue_index").on(table.status, table.runAfter, table.leaseUntil),
    dedupeUnique: uniqueIndex("automation_runs_workspace_automation_dedupe_unique").on(table.workspaceId, table.automationId, table.dedupeKey),
    resourceIndex: index("automation_runs_workspace_resource_index").on(table.workspaceId, table.resourceType, table.resourceId, table.createdAt),
  }),
);

export const automationRunSteps = pgTable(
  "automation_run_steps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    runId: uuid("run_id").notNull().references(() => automationRuns.id, { onDelete: "cascade" }),
    stepId: text("step_id").notNull(),
    stepType: text("step_type").notNull(),
    status: text("status").notNull(),
    attempt: integer("attempt").default(1).notNull(),
    effectStarted: boolean("effect_started").default(false).notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    output: jsonb("output").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    errorCode: text("error_code"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => ({
    runStepUnique: uniqueIndex("automation_run_steps_run_step_unique").on(table.runId, table.stepId),
    workspaceRunIndex: index("automation_run_steps_workspace_run_index").on(table.workspaceId, table.runId, table.startedAt),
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
