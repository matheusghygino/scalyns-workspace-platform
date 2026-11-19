import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, jsonb, numeric, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { connectorConfigs } from "./connectors.js";
import { contacts } from "./contacts.js";
import { leads } from "./leads.js";
import { workspaces } from "./workspaces.js";

export const crmServices = pgTable("crm_services", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id"),
  provider: text("provider").notNull(),
  sourceEntity: text("source_entity").notNull(),
  externalId: text("external_id").notNull(),
  jobExternalId: text("job_external_id"),
  contactId: uuid("contact_id"),
  leadId: uuid("lead_id"),
  title: text("title").notNull(),
  status: text("status").$type<"scheduled" | "completed" | "cancelled" | "unknown">().notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  occurredAt: timestamp("occurred_at", { withTimezone: true }),
  occurredDateSource: text("occurred_date_source"),
  countsAsService: boolean("counts_as_service").default(true).notNull(),
  valueAmount: numeric("value_amount", { precision: 14, scale: 2 }),
  valueCurrency: text("value_currency"),
  valueBasis: text("value_basis"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  source: unique("crm_services_source_unique").on(table.workspaceId, table.connectorConfigId, table.provider, table.sourceEntity, table.externalId).nullsNotDistinct(),
  contact: foreignKey({ columns: [table.workspaceId, table.contactId], foreignColumns: [contacts.workspaceId, contacts.id], name: "crm_services_contact_tenant_fk" }),
  lead: foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "crm_services_lead_tenant_fk" }),
  connection: foreignKey({ columns: [table.connectorConfigId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId], name: "crm_services_connection_tenant_fk" }),
  contactDates: index("crm_services_contact_dates_index").on(table.workspaceId, table.contactId, table.status, table.scheduledAt),
  leadDates: index("crm_services_lead_dates_index").on(table.workspaceId, table.leadId, table.completedAt),
  statusCheck: check("crm_services_status_check", sql`${table.status} in ('scheduled','completed','cancelled','unknown')`),
}));
