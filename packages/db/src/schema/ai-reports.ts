import { foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { aiRules } from "./ai.js";
import { connectorConfigs } from "./connectors.js";
import { integrationJobs } from "./integration-runtime.js";
import { workspaces } from "./workspaces.js";

export const aiReports = pgTable("ai_reports", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  ruleId: uuid("rule_id").notNull(),
  jobId: uuid("job_id").notNull(),
  requestedByMembershipId: uuid("requested_by_membership_id").notNull(),
  requestKey: text("request_key").notNull(),
  scheduledDay: text("scheduled_day"),
  name: text("name").notNull(),
  timezone: text("timezone").notNull(),
  locale: text("locale").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  windowEnd: timestamp("window_end", { withTimezone: true }).notNull(),
  state: text("state").default("queued").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
  metrics: jsonb("metrics").$type<Record<string, unknown>>(),
  coverage: jsonb("coverage").$type<Record<string, unknown>>().default({}).notNull(),
  narrative: jsonb("narrative").$type<Record<string, unknown>>(),
  executive: jsonb("executive").$type<Record<string, unknown>>(),
  synthesis: jsonb("synthesis").$type<Record<string, unknown>>().default({}).notNull(),
  totalItems: integer("total_items").default(0).notNull(),
  processedItems: integer("processed_items").default(0).notNull(),
  failedItems: integer("failed_items").default(0).notNull(),
  errorCode: text("error_code"),
  version: integer("version").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (table) => ({
  identity: uniqueIndex("ai_reports_id_workspace_unique").on(table.id, table.workspaceId),
  request: uniqueIndex("ai_reports_workspace_request_unique").on(table.workspaceId, table.requestKey),
  daily: uniqueIndex("ai_reports_rule_day_unique").on(table.ruleId, table.scheduledDay),
  recent: index("ai_reports_workspace_created_index").on(table.workspaceId, table.createdAt),
  rule: foreignKey({ columns: [table.ruleId, table.workspaceId], foreignColumns: [aiRules.id, aiRules.workspaceId] }),
  job: foreignKey({ columns: [table.jobId, table.workspaceId], foreignColumns: [integrationJobs.id, integrationJobs.workspaceId] }),
}));

export const aiReportExecutiveRevisions = pgTable("ai_report_executive_revisions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  reportId: uuid("report_id").notNull(),
  revision: integer("revision").notNull(),
  executive: jsonb("executive").$type<Record<string, unknown>>().notNull(),
  businessMetrics: jsonb("business_metrics").$type<Record<string, unknown>>().notNull(),
  generatedAt: timestamp("generated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  version: uniqueIndex("ai_report_executive_revisions_version_unique").on(table.reportId, table.revision),
  report: foreignKey({ columns: [table.reportId, table.workspaceId], foreignColumns: [aiReports.id, aiReports.workspaceId] }).onDelete("cascade"),
}));

export const aiReportItems = pgTable("ai_report_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  reportId: uuid("report_id").notNull(),
  conversationId: uuid("conversation_id"),
  callIds: jsonb("call_ids").$type<string[]>().default([]).notNull(),
  leadId: uuid("lead_id"),
  contactId: uuid("contact_id"),
  name: text("name").notNull(),
  personKey: text("person_key").notNull(),
  state: text("state").default("pending").notNull(),
  context: jsonb("context").$type<Record<string, unknown>>().default({}).notNull(),
  sources: jsonb("sources").$type<Array<Record<string, unknown>>>().default([]).notNull(),
  outputs: jsonb("outputs").$type<Array<Record<string, unknown>>>().default([]).notNull(),
  warnings: jsonb("warnings").$type<string[]>().default([]).notNull(),
  nextChunk: integer("next_chunk").default(0).notNull(),
  chunkCount: integer("chunk_count").default(0).notNull(),
  errorCode: text("error_code"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  identity: uniqueIndex("ai_report_items_id_workspace_unique").on(table.id, table.workspaceId),
  conversation: uniqueIndex("ai_report_items_report_conversation_unique").on(table.reportId, table.conversationId),
  queue: index("ai_report_items_report_state_index").on(table.reportId, table.state),
  report: foreignKey({ columns: [table.reportId, table.workspaceId], foreignColumns: [aiReports.id, aiReports.workspaceId] }).onDelete("cascade"),
}));

export const aiReportActions = pgTable("ai_report_actions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  reportId: uuid("report_id").notNull(),
  itemId: uuid("item_id").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  priority: text("priority").default("normal").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }),
  ownerMembershipId: uuid("owner_membership_id"),
  payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
  evidence: jsonb("evidence").$type<Array<{ sourceId: string; quote: string }>>().default([]).notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  state: text("state").default("suggested").notNull(),
  resourceId: uuid("resource_id"),
  resourceType: text("resource_type"),
  errorCode: text("error_code"),
  version: integer("version").default(1).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  reportKey: uniqueIndex("ai_report_actions_report_dedupe_unique").on(table.reportId, table.dedupeKey),
  report: foreignKey({ columns: [table.reportId, table.workspaceId], foreignColumns: [aiReports.id, aiReports.workspaceId] }).onDelete("cascade"),
  item: foreignKey({ columns: [table.itemId, table.workspaceId], foreignColumns: [aiReportItems.id, aiReportItems.workspaceId] }),
}));

export const aiReportEffects = pgTable("ai_report_effects", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  dedupeKey: text("dedupe_key").notNull(),
  resourceId: uuid("resource_id").notNull(),
  resourceType: text("resource_type").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ dedupe: uniqueIndex("ai_report_effects_workspace_dedupe_unique").on(table.workspaceId, table.dedupeKey) }));

export const aiReportUsage = pgTable("ai_report_usage", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull(),
  reportId: uuid("report_id").notNull(),
  connectionId: uuid("connection_id").notNull(),
  requestKey: text("request_key").notNull(),
  attempt: integer("attempt").notNull(),
  model: text("model").notNull(),
  day: text("day").notNull(),
  state: text("state").default("reserved").notNull(),
  reservedTokens: integer("reserved_tokens").notNull(),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  totalTokens: integer("total_tokens"),
  providerRequestId: text("provider_request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => ({
  work: uniqueIndex("ai_report_usage_request_attempt_unique").on(table.reportId, table.requestKey, table.attempt),
  budget: index("ai_report_usage_connection_day_index").on(table.connectionId, table.day),
  report: foreignKey({ columns: [table.reportId, table.workspaceId], foreignColumns: [aiReports.id, aiReports.workspaceId] }).onDelete("cascade"),
  connection: foreignKey({ columns: [table.connectionId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId] }),
}));
