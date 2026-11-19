import { sql } from "drizzle-orm";
import { foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { aiRules } from "./ai.js";
import { aiAnalyses } from "./ai.js";
import { communicationConversations } from "./communications.js";
import { contacts } from "./contacts.js";
import { integrationJobs } from "./integration-runtime.js";
import { leads } from "./leads.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const aiReconciliationRuns = pgTable("ai_reconciliation_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  ruleId: uuid("rule_id").notNull(),
  jobId: uuid("job_id").notNull(),
  day: text("day").notNull(),
  timezone: text("timezone").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }),
  windowEnd: timestamp("window_end", { withTimezone: true }),
  state: text("state").default("pending").notNull(),
  totalItems: integer("total_items").default(0).notNull(),
  processedItems: integer("processed_items").default(0).notNull(),
  reviewItems: integer("review_items").default(0).notNull(),
  createdLeads: integer("created_leads").default(0).notNull(),
  appliedActions: integer("applied_actions").default(0).notNull(),
  errorCode: text("error_code"),
  summary: jsonb("summary").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
}, (table) => ({
  identity: uniqueIndex("ai_reconciliation_runs_id_workspace_unique").on(table.id, table.workspaceId),
  ruleDay: uniqueIndex("ai_reconciliation_runs_rule_day_unique").on(table.ruleId, table.day),
  job: uniqueIndex("ai_reconciliation_runs_job_unique").on(table.jobId),
  schedule: index("ai_reconciliation_runs_workspace_created_index").on(table.workspaceId, table.createdAt),
  ruleTenant: foreignKey({ columns: [table.ruleId, table.workspaceId], foreignColumns: [aiRules.id, aiRules.workspaceId], name: "ai_reconciliation_runs_rule_tenant_fk" }),
  jobTenant: foreignKey({ columns: [table.jobId, table.workspaceId], foreignColumns: [integrationJobs.id, integrationJobs.workspaceId], name: "ai_reconciliation_runs_job_tenant_fk" }),
}));

export const aiReconciliationItems = pgTable("ai_reconciliation_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  runId: uuid("run_id").notNull(),
  conversationId: uuid("conversation_id"),
  analysisId: uuid("analysis_id"),
  contactId: uuid("contact_id"),
  leadId: uuid("lead_id"),
  phone: text("phone"),
  fingerprint: text("fingerprint").notNull(),
  state: text("state").default("pending").notNull(),
  classification: text("classification"),
  confidence: text("confidence"),
  summary: text("summary"),
  evidence: jsonb("evidence").$type<Array<{ sourceId: string; quote: string }>>().default(sql`'[]'::jsonb`).notNull(),
  proposedActions: jsonb("proposed_actions").$type<unknown[]>().default(sql`'[]'::jsonb`).notNull(),
  appliedActions: jsonb("applied_actions").$type<unknown[]>().default(sql`'[]'::jsonb`).notNull(),
  errorCode: text("error_code"),
  reviewedByMembershipId: uuid("reviewed_by_membership_id"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  identity: uniqueIndex("ai_reconciliation_items_id_workspace_unique").on(table.id, table.workspaceId),
  fingerprint: uniqueIndex("ai_reconciliation_items_run_fingerprint_unique").on(table.runId, table.fingerprint),
  runIndex: index("ai_reconciliation_items_run_state_index").on(table.runId, table.state),
  conversationIndex: index("ai_reconciliation_items_workspace_conversation_index").on(table.workspaceId, table.conversationId),
  analysisIndex: index("ai_reconciliation_items_analysis_index").on(table.analysisId),
  runTenant: foreignKey({ columns: [table.runId, table.workspaceId], foreignColumns: [aiReconciliationRuns.id, aiReconciliationRuns.workspaceId], name: "ai_reconciliation_items_run_tenant_fk" }),
  conversationTenant: foreignKey({ columns: [table.workspaceId, table.conversationId], foreignColumns: [communicationConversations.workspaceId, communicationConversations.id], name: "ai_reconciliation_items_conversation_tenant_fk" }),
  analysisTenant: foreignKey({ columns: [table.workspaceId, table.analysisId], foreignColumns: [aiAnalyses.workspaceId, aiAnalyses.id], name: "ai_reconciliation_items_analysis_tenant_fk" }),
  contactTenant: foreignKey({ columns: [table.workspaceId, table.contactId], foreignColumns: [contacts.workspaceId, contacts.id], name: "ai_reconciliation_items_contact_tenant_fk" }),
  leadTenant: foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "ai_reconciliation_items_lead_tenant_fk" }),
  reviewerTenant: foreignKey({ columns: [table.workspaceId, table.reviewedByMembershipId], foreignColumns: [workspaceMemberships.workspaceId, workspaceMemberships.id], name: "ai_reconciliation_items_reviewer_tenant_fk" }),
}));
