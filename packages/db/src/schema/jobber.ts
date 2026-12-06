import { index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { connectorConfigs } from "./connectors.js";
import { workspaces } from "./workspaces.js";
import { integrationJobs } from "./integration-runtime.js";

const jobberBaseColumns = {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
  jobberId: text("jobber_id").notNull(),
  jobberWebUri: text("jobber_web_uri"),
  rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default({}).notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

export const jobberClients = pgTable("jobber_clients", {
  ...jobberBaseColumns,
  name: text("name"),
  isCompany: text("is_company"),
  isLead: text("is_lead"),
  primaryEmail: text("primary_email"),
  primaryPhone: text("primary_phone"),
  jobberCreatedAt: timestamp("jobber_created_at", { withTimezone: true }),
  jobberUpdatedAt: timestamp("jobber_updated_at", { withTimezone: true }),
}, (table) => ({
  uniqueJobberClient: uniqueIndex("jobber_clients_config_jobber_id_unique").on(table.connectorConfigId, table.jobberId),
  workspaceIndex: index("jobber_clients_workspace_index").on(table.workspaceId, table.name),
}));

export const jobberRequests = pgTable("jobber_requests", {
  ...jobberBaseColumns,
  title: text("title"),
  requestStatus: text("request_status"),
  source: text("source"),
  contactName: text("contact_name"),
  email: text("email"),
  phone: text("phone"),
  clientJobberId: text("client_jobber_id"),
  clientName: text("client_name"),
  jobberCreatedAt: timestamp("jobber_created_at", { withTimezone: true }),
  jobberUpdatedAt: timestamp("jobber_updated_at", { withTimezone: true }),
}, (table) => ({
  uniqueJobberRequest: uniqueIndex("jobber_requests_config_jobber_id_unique").on(table.connectorConfigId, table.jobberId),
  workspaceIndex: index("jobber_requests_workspace_status_index").on(table.workspaceId, table.requestStatus),
}));

export const jobberJobs = pgTable("jobber_jobs", {
  ...jobberBaseColumns,
  jobNumber: text("job_number"),
  title: text("title"),
  jobStatus: text("job_status"),
  jobType: text("job_type"),
  total: text("total"),
  totalAmount: numeric("total_amount", { precision: 14, scale: 2 }),
  currency: text("currency"),
  clientJobberId: text("client_jobber_id"),
  clientName: text("client_name"),
  startAt: timestamp("start_at", { withTimezone: true }),
  endAt: timestamp("end_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  jobberCreatedAt: timestamp("jobber_created_at", { withTimezone: true }),
  jobberUpdatedAt: timestamp("jobber_updated_at", { withTimezone: true }),
}, (table) => ({
  uniqueJobberJob: uniqueIndex("jobber_jobs_config_jobber_id_unique").on(table.connectorConfigId, table.jobberId),
  workspaceIndex: index("jobber_jobs_workspace_status_index").on(table.workspaceId, table.jobStatus),
}));

export const jobberVisits = pgTable("jobber_visits", {
  ...jobberBaseColumns,
  title: text("title"),
  visitStatus: text("visit_status"),
  isComplete: text("is_complete"),
  jobJobberId: text("job_jobber_id"),
  jobNumber: text("job_number"),
  clientJobberId: text("client_jobber_id"),
  clientName: text("client_name"),
  startAt: timestamp("start_at", { withTimezone: true }),
  endAt: timestamp("end_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  jobberCreatedAt: timestamp("jobber_created_at", { withTimezone: true }),
}, (table) => ({
  uniqueJobberVisit: uniqueIndex("jobber_visits_config_jobber_id_unique").on(table.connectorConfigId, table.jobberId),
  workspaceIndex: index("jobber_visits_workspace_status_index").on(table.workspaceId, table.visitStatus),
}));

export const jobberQuotes = pgTable("jobber_quotes", {
  ...jobberBaseColumns,
  quoteNumber: text("quote_number"),
  title: text("title"),
  quoteStatus: text("quote_status"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  clientJobberId: text("client_jobber_id"),
  clientName: text("client_name"),
  jobberCreatedAt: timestamp("jobber_created_at", { withTimezone: true }),
  jobberUpdatedAt: timestamp("jobber_updated_at", { withTimezone: true }),
}, (table) => ({
  uniqueJobberQuote: uniqueIndex("jobber_quotes_config_jobber_id_unique").on(table.connectorConfigId, table.jobberId),
  workspaceIndex: index("jobber_quotes_workspace_status_index").on(table.workspaceId, table.quoteStatus),
}));

export const jobberInvoices = pgTable("jobber_invoices", {
  ...jobberBaseColumns,
  invoiceNumber: text("invoice_number"),
  invoiceStatus: text("invoice_status"),
  subject: text("subject"),
  clientJobberId: text("client_jobber_id"),
  clientName: text("client_name"),
  issuedDate: timestamp("issued_date", { withTimezone: true }),
  dueDate: timestamp("due_date", { withTimezone: true }),
  receivedDate: timestamp("received_date", { withTimezone: true }),
  jobberCreatedAt: timestamp("jobber_created_at", { withTimezone: true }),
  jobberUpdatedAt: timestamp("jobber_updated_at", { withTimezone: true }),
}, (table) => ({
  uniqueJobberInvoice: uniqueIndex("jobber_invoices_config_jobber_id_unique").on(table.connectorConfigId, table.jobberId),
  workspaceIndex: index("jobber_invoices_workspace_status_index").on(table.workspaceId, table.invoiceStatus),
}));

export const jobberSyncState = pgTable("jobber_sync_state", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
  entity: text("entity").notNull(),
  lastCursor: text("last_cursor"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  uniqueJobberSyncState: uniqueIndex("jobber_sync_state_config_entity_unique").on(table.connectorConfigId, table.entity),
}));

export const jobberCrmLinks = pgTable("jobber_crm_links", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
  jobberEntity: text("jobber_entity").notNull(),
  jobberId: text("jobber_id").notNull(),
  crmEntity: text("crm_entity").notNull(),
  crmId: uuid("crm_id").notNull(),
  linkSource: text("link_source").default("manual").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  jobberUnique: uniqueIndex("jobber_crm_links_jobber_unique").on(table.connectorConfigId, table.jobberEntity, table.jobberId, table.crmEntity),
  crmIndex: index("jobber_crm_links_crm_index").on(table.workspaceId, table.crmEntity, table.crmId),
}));

export const jobberSyncRuns = pgTable("jobber_sync_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
  trigger: text("trigger").default("manual").notNull(),
  integrationJobId: uuid("integration_job_id").references(() => integrationJobs.id, { onDelete: "set null" }),
  integrationAttempt: integer("integration_attempt"),
  status: text("status").default("running").notNull(),
  accountJobberId: text("account_jobber_id"),
  fetchedCounts: jsonb("fetched_counts").$type<Record<string, number>>().default({}).notNull(),
  projectionSummary: jsonb("projection_summary").$type<Record<string, number>>().default({}).notNull(),
  errors: jsonb("errors").$type<Record<string, string>>().default({}).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  connectorStartedIndex: index("jobber_sync_runs_connector_started_index").on(table.connectorConfigId, table.startedAt),
  workspaceStatusIndex: index("jobber_sync_runs_workspace_status_index").on(table.workspaceId, table.status),
}));

export const jobberCrmOperations = pgTable("jobber_crm_operations", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
  jobberEntity: text("jobber_entity").notNull(),
  jobberId: text("jobber_id").notNull(),
  operation: text("operation").notNull(),
  status: text("status").default("pending").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  crmEntity: text("crm_entity"),
  crmId: uuid("crm_id"),
  lastError: text("last_error"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  operationUnique: uniqueIndex("jobber_crm_operations_unique").on(table.connectorConfigId, table.jobberEntity, table.jobberId, table.operation),
  workspaceStatusIndex: index("jobber_crm_operations_workspace_status_index").on(table.workspaceId, table.status),
}));
