import { boolean, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { connectorConfigs } from "./connectors.js";
import { communicationConversations } from "./communications.js";
import { integrationJobs } from "./integration-runtime.js";
import { leads } from "./leads.js";
import { pipelines } from "./pipelines.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const aiRules = pgTable("ai_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull(),
  sourceConnectionId: uuid("source_connection_id").notNull(),
  pipelineId: uuid("pipeline_id").notNull(),
  runAsMembershipId: uuid("run_as_membership_id").notNull(),
  name: text("name").notNull(),
  enabled: boolean("enabled").default(false).notNull(),
  scheduleEnabled: boolean("schedule_enabled").default(false).notNull(),
  activatedAt: timestamp("activated_at", { withTimezone: true }).defaultNow().notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
  version: integer("version").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  identity: uniqueIndex("ai_rules_id_workspace_unique").on(table.id, table.workspaceId),
  connection: foreignKey({ columns: [table.connectionId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId], name: "ai_rules_connection_tenant_fk" }),
  source: foreignKey({ columns: [table.sourceConnectionId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId], name: "ai_rules_source_tenant_fk" }),
  pipeline: foreignKey({ columns: [table.workspaceId, table.pipelineId], foreignColumns: [pipelines.workspaceId, pipelines.id], name: "ai_rules_pipeline_tenant_fk" }),
  principal: foreignKey({ columns: [table.workspaceId, table.runAsMembershipId], foreignColumns: [workspaceMemberships.workspaceId, workspaceMemberships.id], name: "ai_rules_principal_tenant_fk" }),
  schedule: index("ai_rules_schedule_index").on(table.enabled, table.scheduleEnabled, table.updatedAt),
}));

export const aiAnalyses = pgTable("ai_analyses", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  ruleId: uuid("rule_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  jobId: uuid("job_id").notNull(),
  leadId: uuid("lead_id").notNull(),
  conversationId: uuid("conversation_id").notNull(),
  requestedByMembershipId: uuid("requested_by_membership_id").notNull(),
  connectionVersion: integer("connection_version").notNull(),
  sourceConnectionVersion: integer("source_connection_version").notNull(),
  sourceRevision: text("source_revision").notNull(),
  sourceStart: timestamp("source_start", { withTimezone: true }),
  sourceEnd: timestamp("source_end", { withTimezone: true }),
  leadSnapshotHash: text("lead_snapshot_hash").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  state: text("state").default("pending").notNull(),
  errorCode: text("error_code"),
  context: jsonb("context").$type<Record<string, unknown>>().default({}).notNull(),
  output: jsonb("output").$type<Record<string, unknown>>(),
  appliedChanges: jsonb("applied_changes").$type<unknown[]>().default([]).notNull(),
  reviewedByMembershipId: uuid("reviewed_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  version: integer("version").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  identity: uniqueIndex("ai_analyses_id_workspace_unique").on(table.id, table.workspaceId),
  dedupe: uniqueIndex("ai_analyses_rule_dedupe_unique").on(table.ruleId, table.dedupeKey),
  job: uniqueIndex("ai_analyses_job_unique").on(table.jobId),
  ruleTenant: foreignKey({ columns: [table.ruleId, table.workspaceId], foreignColumns: [aiRules.id, aiRules.workspaceId], name: "ai_analyses_rule_tenant_fk" }),
  jobTenant: foreignKey({ columns: [table.jobId, table.workspaceId], foreignColumns: [integrationJobs.id, integrationJobs.workspaceId], name: "ai_analyses_job_tenant_fk" }),
  leadTenant: foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "ai_analyses_lead_tenant_fk" }),
  conversationTenant: foreignKey({ columns: [table.workspaceId, table.conversationId], foreignColumns: [communicationConversations.workspaceId, communicationConversations.id], name: "ai_analyses_conversation_tenant_fk" }),
  principalTenant: foreignKey({ columns: [table.workspaceId, table.requestedByMembershipId], foreignColumns: [workspaceMemberships.workspaceId, workspaceMemberships.id], name: "ai_analyses_principal_tenant_fk" }),
  leadCreated: index("ai_analyses_lead_created_index").on(table.workspaceId, table.leadId, table.createdAt),
}));

/** Every dispatched request keeps a reservation until usage is known. Unknown is never zero. */
export const aiUsage = pgTable("ai_usage", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  connectionId: uuid("connection_id").notNull(),
  analysisId: uuid("analysis_id").notNull(),
  attempt: integer("attempt").notNull(),
  day: text("day").notNull(),
  state: text("state").default("reserved").notNull(),
  reservedTokens: integer("reserved_tokens").notNull(),
  inputTokens: integer("input_tokens"),
  cachedInputTokens: integer("cached_input_tokens"),
  outputTokens: integer("output_tokens"),
  totalTokens: integer("total_tokens"),
  estimatedCostMicrousd: integer("estimated_cost_microusd"),
  pricingVersion: text("pricing_version").notNull(),
  model: text("model").notNull(),
  providerRequestId: text("provider_request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => ({
  connection: foreignKey({ columns: [table.connectionId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId], name: "ai_usage_connection_tenant_fk" }),
  analysis: foreignKey({ columns: [table.analysisId, table.workspaceId], foreignColumns: [aiAnalyses.id, aiAnalyses.workspaceId], name: "ai_usage_analysis_tenant_fk" }),
  attemptUnique: uniqueIndex("ai_usage_analysis_attempt_unique").on(table.analysisId, table.attempt),
  budget: index("ai_usage_budget_index").on(table.connectionId, table.day),
}));

/** Evidence-backed planner creations are deduplicated across analyses and recipes. */
export const aiActionApplications = pgTable("ai_action_applications", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  analysisId: uuid("analysis_id").notNull(),
  leadId: uuid("lead_id").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  kind: text("kind").notNull(),
  resourceId: uuid("resource_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  dedupe: uniqueIndex("ai_action_applications_dedupe_unique").on(table.workspaceId, table.leadId, table.dedupeKey),
  analysis: foreignKey({ columns: [table.analysisId, table.workspaceId], foreignColumns: [aiAnalyses.id, aiAnalyses.workspaceId], name: "ai_actions_analysis_tenant_fk" }).onDelete("cascade"),
  lead: foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "ai_actions_lead_tenant_fk" }).onDelete("cascade"),
}));
