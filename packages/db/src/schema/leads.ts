import { sql } from "drizzle-orm";
import { foreignKey, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";
import { organizations } from "./organizations.js";
import { pipelineStages, pipelines } from "./pipelines.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    pipelineId: uuid("pipeline_id").notNull().references(() => pipelines.id, { onDelete: "restrict" }),
    stageId: uuid("stage_id").notNull().references(() => pipelineStages.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    description: text("description"),
    valueAmount: numeric("value_amount", { precision: 14, scale: 2 }),
    valueCurrency: text("value_currency").default("BRL").notNull(),
    source: text("source"),
    status: text("status").default("open").notNull(),
    recordKind: text("record_kind").$type<"opportunity" | "customer">().default("opportunity").notNull(),
    originOpportunityId: uuid("origin_opportunity_id"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    scheduledSource: text("scheduled_source"),
    firstServiceAt: timestamp("first_service_at", { withTimezone: true }),
    lastServiceAt: timestamp("last_service_at", { withTimezone: true }),
    nextServiceAt: timestamp("next_service_at", { withTimezone: true }),
    completedServiceCount: integer("completed_service_count").default(0).notNull(),
    commercialStatus: text("commercial_status"),
    commercialClosedAt: timestamp("commercial_closed_at", { withTimezone: true }),
    commercialValueAmount: numeric("commercial_value_amount", { precision: 14, scale: 2 }),
    commercialValueCurrency: text("commercial_value_currency"),
    commercialPipelineId: uuid("commercial_pipeline_id"),
    commercialStageId: uuid("commercial_stage_id"),
    commercialFrozenAt: timestamp("commercial_frozen_at", { withTimezone: true }),
    lostReason: text("lost_reason"),
    primaryContactId: uuid("primary_contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    ownerMembershipId: uuid("owner_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }),
    acquisitionDateSource: text("acquisition_date_source"),
    stageEnteredAt: timestamp("stage_entered_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceIdentity: uniqueIndex("leads_workspace_id_unique").on(table.workspaceId, table.id),
    originTenant: foreignKey({ columns: [table.workspaceId, table.originOpportunityId], foreignColumns: [table.workspaceId, table.id], name: "leads_origin_opportunity_tenant_fk" }),
    kindIndex: index("leads_workspace_kind_index").on(table.workspaceId, table.recordKind),
    organizationIndex: index("leads_workspace_organization_index").on(table.workspaceId, table.organizationId),
    ownerIndex: index("leads_workspace_owner_index").on(table.workspaceId, table.ownerMembershipId),
    pipelineStageIndex: index("leads_workspace_pipeline_stage_archived_index").on(table.workspaceId, table.pipelineId, table.stageId, table.archivedAt),
    stageDwellIndex: index("leads_workspace_pipeline_stage_dwell_index").on(table.workspaceId, table.pipelineId, table.stageId, table.stageEnteredAt, table.archivedAt),
    primaryContactIndex: index("leads_workspace_primary_contact_index").on(table.workspaceId, table.primaryContactId),
    statusIndex: index("leads_workspace_status_index").on(table.workspaceId, table.status),
  }),
);

export const leadContactLinks = pgTable(
  "lead_contact_links",
  {
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
    role: text("role").default("other").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    contactIndex: index("lead_contact_links_contact_id_index").on(table.contactId),
    leadIndex: index("lead_contact_links_lead_id_index").on(table.leadId),
  }),
);

export const leadTags = pgTable(
  "lead_tags",
  {
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
  },
  (table) => ({
    workspaceTagIndex: index("lead_tags_workspace_tag_index").on(table.workspaceId, table.tag),
  }),
);

export const pipelineTags = pgTable(
  "pipeline_tags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").default("#3b82f6").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceNameUnique: uniqueIndex("pipeline_tags_workspace_name_unique").on(table.workspaceId, table.name),
    workspaceNameIndex: index("pipeline_tags_workspace_name_index").on(table.workspaceId, table.name),
  }),
);

export const leadSources = pgTable(
  "lead_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceNameUnique: uniqueIndex("lead_sources_workspace_name_unique").on(table.workspaceId, table.name),
    workspaceNameIndex: index("lead_sources_workspace_name_index").on(table.workspaceId, table.name),
  }),
);

export const leadStageMovements = pgTable(
  "lead_stage_movements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    fromStageId: uuid("from_stage_id").references(() => pipelineStages.id, { onDelete: "set null" }),
    toStageId: uuid("to_stage_id").references(() => pipelineStages.id, { onDelete: "set null" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    movedByMembershipId: uuid("moved_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    movedAt: timestamp("moved_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    leadIndex: index("lead_stage_movements_lead_id_index").on(table.leadId),
    workspaceMovedAtIndex: index("lead_stage_movements_workspace_moved_at_index").on(table.workspaceId, table.movedAt),
  }),
);

export const leadNotes = pgTable(
  "lead_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    leadCreatedIndex: index("lead_notes_lead_created_index").on(table.leadId, table.createdAt),
    workspaceLeadIndex: index("lead_notes_workspace_lead_index").on(table.workspaceId, table.leadId),
  }),
);
