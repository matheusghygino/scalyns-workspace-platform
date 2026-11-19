import { sql } from "drizzle-orm";
import { foreignKey, index, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { connectorConfigs } from "./connectors.js";
import { contacts } from "./contacts.js";
import { leads } from "./leads.js";
import { workspaces } from "./workspaces.js";

/** Source-agnostic acquisition facts. A row records that a lead arrived from an
 * acquisition channel and, once reconciled, whether it turned into a CRM
 * opportunity/win. It also preserves leads that never reached the CRM. */
export const acquisitionLeads = pgTable(
  "acquisition_leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "set null" }),
    source: text("source").notNull(),
    sourceEntity: text("source_entity"),
    sourceId: text("source_id").notNull(),
    arrivedAt: timestamp("arrived_at", { withTimezone: true }),
    status: text("status").default("arrived").notNull(),
    wonAt: timestamp("won_at", { withTimezone: true }),
    contactName: text("contact_name"),
    contactPhone: text("contact_phone"),
    contactEmail: text("contact_email"),
    valueAmount: numeric("value_amount", { precision: 14, scale: 2 }),
    valueCurrency: text("value_currency"),
    crmContactId: uuid("crm_contact_id").references(() => contacts.id, { onDelete: "set null" }),
    crmLeadId: uuid("crm_lead_id").references(() => leads.id, { onDelete: "set null" }),
    matchedStrategy: text("matched_strategy"),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    sourceUnique: uniqueIndex("acquisition_leads_source_unique").on(table.workspaceId, table.connectorConfigId, table.source, table.sourceId),
    workspaceSourceIndex: index("acquisition_leads_workspace_source_index").on(table.workspaceId, table.source, table.arrivedAt),
    workspaceStatusIndex: index("acquisition_leads_workspace_status_index").on(table.workspaceId, table.status, table.wonAt),
    workspaceContactIndex: index("acquisition_leads_workspace_contact_index").on(table.workspaceId, table.crmContactId),
  }),
);

export const acquisitionSyncState = pgTable(
  "acquisition_sync_state",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    lastCursor: text("last_cursor"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    uniqueAcquisitionSyncState: uniqueIndex("acquisition_sync_state_config_source_unique").on(table.connectorConfigId, table.source),
  }),
);

/** Genuine requests are business events, independently of card creation/import time. */
export const crmAcquisitionRequests = pgTable("crm_acquisition_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  requestKey: text("request_key").notNull(),
  contactId: uuid("contact_id"),
  leadId: uuid("lead_id"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  source: text("source").notNull(),
  dateSource: text("date_source").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  request: uniqueIndex("crm_acquisition_requests_key_unique").on(table.workspaceId, table.requestKey),
  customer: index("crm_acquisition_requests_customer_date_index").on(table.workspaceId, table.contactId, table.occurredAt),
  contact: foreignKey({ columns: [table.workspaceId, table.contactId], foreignColumns: [contacts.workspaceId, contacts.id], name: "crm_acquisition_requests_contact_tenant_fk" }),
  lead: foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "crm_acquisition_requests_lead_tenant_fk" }),
}));
