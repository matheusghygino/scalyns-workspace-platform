import { sql } from "drizzle-orm";
import { foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { connectorConfigs } from "./connectors.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const integrationJobs = pgTable("integration_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull(),
  kind: text("kind").notNull(),
  state: text("state").default("pending").notNull(),
  requestKey: text("request_key").notNull(),
  trigger: text("trigger").notNull(),
  requestedByMembershipId: uuid("requested_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
  connectionVersion: integer("connection_version").notNull(),
  version: integer("version").default(1).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  failures: integer("failures").default(0).notNull(),
  maxFailures: integer("max_failures").default(8).notNull(),
  runAfter: timestamp("run_after", { withTimezone: true }).defaultNow().notNull(),
  leaseToken: uuid("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  lastErrorCode: text("last_error_code"),
  progress: jsonb("progress").$type<{ completedEntities?: string[]; cursorHash?: string }>().default({}).notNull(),
  result: jsonb("result").$type<Record<string, unknown>>().default({}).notNull(),
  correlationId: uuid("correlation_id").defaultRandom().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  workspaceConnection: foreignKey({ columns: [table.connectorConfigId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId], name: "integration_jobs_workspace_connection_fk" }).onDelete("cascade"),
  workspaceIdentity: uniqueIndex("integration_jobs_id_workspace_unique").on(table.id, table.workspaceId),
  requestUnique: uniqueIndex("integration_jobs_connection_request_unique").on(table.connectorConfigId, table.requestKey),
   activeUnique: uniqueIndex("integration_jobs_connection_active_unique").on(table.connectorConfigId, table.kind).where(sql`${table.kind} = 'jobber.sync' and ${table.state} in ('pending','retry','running')`),
  claimIndex: index("integration_jobs_claim_index").on(table.state, table.runAfter, table.leaseUntil),
  connectionCreatedIndex: index("integration_jobs_connection_created_index").on(table.workspaceId, table.connectorConfigId, table.createdAt),
}));

export const integrationJobAttempts = pgTable("integration_job_attempts", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  jobId: uuid("job_id").notNull(),
  attempt: integer("attempt").notNull(),
  state: text("state").default("running").notNull(),
  leaseToken: uuid("lease_token").notNull(),
  connectionVersion: integer("connection_version").notNull(),
  executedBy: text("executed_by").default("native-integration-worker").notNull(),
  errorCode: text("error_code"),
  result: jsonb("result").$type<Record<string, unknown>>().default({}).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => ({
  workspaceJob: foreignKey({ columns: [table.jobId, table.workspaceId], foreignColumns: [integrationJobs.id, integrationJobs.workspaceId], name: "integration_job_attempts_workspace_job_fk" }).onDelete("cascade"),
  attemptUnique: uniqueIndex("integration_job_attempts_job_attempt_unique").on(table.jobId, table.attempt),
}));

export const integrationEvents = pgTable("integration_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  version: integer("version").default(1).notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  connectorConfigId: uuid("connector_config_id").notNull(),
  jobId: uuid("job_id").notNull(),
  provider: text("provider").notNull(),
  type: text("type").notNull(),
  source: text("source").notNull(),
  resourceType: text("resource_type").default("integration_job").notNull(),
  resourceId: uuid("resource_id").notNull(),
  correlationId: uuid("correlation_id").notNull(),
  causationId: uuid("causation_id"),
  dedupeKey: text("dedupe_key").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
}, (table) => ({
  workspaceConnection: foreignKey({ columns: [table.connectorConfigId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId], name: "integration_events_workspace_connection_fk" }).onDelete("cascade"),
  workspaceJob: foreignKey({ columns: [table.jobId, table.workspaceId], foreignColumns: [integrationJobs.id, integrationJobs.workspaceId], name: "integration_events_workspace_job_fk" }).onDelete("cascade"),
  dedupeUnique: uniqueIndex("integration_events_connection_dedupe_unique").on(table.connectorConfigId, table.dedupeKey),
  jobCreatedIndex: index("integration_events_job_created_index").on(table.jobId, table.receivedAt),
}));
