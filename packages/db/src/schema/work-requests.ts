import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";
import { organizations } from "./organizations.js";
import { teams } from "./teams.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const workRequestBoards = pgTable(
  "work_request_boards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color"),
    visibility: text("visibility").$type<"workspace" | "team" | "personal">().default("personal").notNull(),
    ownerMembershipId: uuid("owner_membership_id"),
    teamId: uuid("team_id"),
    isDefault: boolean("is_default").default(false).notNull(),
    legacyAccess: boolean("legacy_access").default(false).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceIdUnique: uniqueIndex("work_request_boards_workspace_id_id_unique").on(table.workspaceId, table.id),
    audienceIndex: index("work_request_boards_workspace_audience_index").on(table.workspaceId, table.visibility, table.teamId, table.ownerMembershipId, table.archivedAt),
    audienceCheck: check("work_request_boards_audience_check", sql`${table.visibility} in ('workspace', 'team', 'personal') and (${table.legacyAccess} or ${table.ownerMembershipId} is not null) and ((${table.visibility} = 'team' and ${table.teamId} is not null) or (${table.visibility} <> 'team' and ${table.teamId} is null))`),
    ownerTenantFk: foreignKey({ name: "work_request_boards_owner_tenant_fk", columns: [table.workspaceId, table.ownerMembershipId], foreignColumns: [workspaceMemberships.workspaceId, workspaceMemberships.id] }),
    teamTenantFk: foreignKey({ name: "work_request_boards_team_tenant_fk", columns: [table.workspaceId, table.teamId], foreignColumns: [teams.workspaceId, teams.id] }),
    workspaceDefaultUnique: uniqueIndex("work_request_boards_workspace_default_unique").on(table.workspaceId).where(sql`${table.isDefault} and ${table.visibility} = 'workspace' and ${table.archivedAt} is null`),
    teamDefaultUnique: uniqueIndex("work_request_boards_team_default_unique").on(table.workspaceId, table.teamId).where(sql`${table.isDefault} and ${table.visibility} = 'team' and ${table.archivedAt} is null`),
    personalDefaultUnique: uniqueIndex("work_request_boards_personal_default_unique").on(table.workspaceId, table.ownerMembershipId).where(sql`${table.isDefault} and ${table.visibility} = 'personal' and ${table.archivedAt} is null`),
  }),
);

export const workRequestCategories = pgTable(
  "work_request_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").default("#64748b").notNull(),
    order: integer("order").default(0).notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceArchivedIndex: index("work_request_categories_workspace_archived_index").on(table.workspaceId, table.archivedAt),
    workspaceNameUnique: uniqueIndex("work_request_categories_workspace_name_unique").on(table.workspaceId, table.name),
    workspaceOrderIndex: index("work_request_categories_workspace_order_index").on(table.workspaceId, table.order),
  }),
);

export const workRequests = pgTable(
  "work_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    boardId: uuid("board_id").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").default("new").notNull(),
    priority: text("priority").default("normal").notNull(),
    categoryId: uuid("category_id").references(() => workRequestCategories.id, { onDelete: "set null" }),
    ownerMembershipId: uuid("owner_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    relatedProjectRef: text("related_project_ref"),
    waitingReason: text("waiting_reason"),
    dueDate: timestamp("due_date", { withTimezone: true }),
    startDate: timestamp("start_date", { withTimezone: true }),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    boardTenantFk: foreignKey({ name: "work_requests_board_tenant_fk", columns: [table.workspaceId, table.boardId], foreignColumns: [workRequestBoards.workspaceId, workRequestBoards.id] }),
    boardStatusIndex: index("work_requests_workspace_board_status_index").on(table.workspaceId, table.boardId, table.status, table.archivedAt),
    categoryIndex: index("work_requests_workspace_category_index").on(table.workspaceId, table.categoryId),
    contactIndex: index("work_requests_workspace_contact_index").on(table.workspaceId, table.contactId),
    createdIndex: index("work_requests_workspace_created_index").on(table.workspaceId, table.createdAt),
    dueIndex: index("work_requests_workspace_due_index").on(table.workspaceId, table.dueDate),
    organizationIndex: index("work_requests_workspace_organization_index").on(table.workspaceId, table.organizationId),
    ownerStatusDueIndex: index("work_requests_workspace_owner_status_due_index").on(table.workspaceId, table.ownerMembershipId, table.status, table.dueDate),
    priorityIndex: index("work_requests_workspace_priority_index").on(table.workspaceId, table.priority),
    statusIndex: index("work_requests_workspace_status_index").on(table.workspaceId, table.status),
    workspaceArchivedIndex: index("work_requests_workspace_archived_index").on(table.workspaceId, table.archivedAt),
  }),
);

export const workRequestChecklistItems = pgTable(
  "work_request_checklist_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    workRequestId: uuid("work_request_id").notNull().references(() => workRequests.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    order: integer("order").default(0).notNull(),
    isCompleted: boolean("is_completed").default(false).notNull(),
    completedByMembershipId: uuid("completed_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    requestOrderIndex: index("work_request_checklist_request_order_index").on(table.workRequestId, table.order),
    workspaceRequestIndex: index("work_request_checklist_workspace_request_index").on(table.workspaceId, table.workRequestId),
  }),
);

export const workRequestComments = pgTable(
  "work_request_comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    workRequestId: uuid("work_request_id").notNull().references(() => workRequests.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    requestCreatedIndex: index("work_request_comments_request_created_index").on(table.workRequestId, table.createdAt),
    workspaceRequestIndex: index("work_request_comments_workspace_request_index").on(table.workspaceId, table.workRequestId),
  }),
);

export const workRequestAttachments = pgTable(
  "work_request_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    workRequestId: uuid("work_request_id").notNull().references(() => workRequests.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    fileUrl: text("file_url").notNull(),
    contentType: text("content_type"),
    sizeBytes: integer("size_bytes"),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    requestCreatedIndex: index("work_request_attachments_request_created_index").on(table.workRequestId, table.createdAt),
    workspaceRequestIndex: index("work_request_attachments_workspace_request_index").on(table.workspaceId, table.workRequestId),
  }),
);

export const workRequestHistory = pgTable(
  "work_request_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    workRequestId: uuid("work_request_id").notNull().references(() => workRequests.id, { onDelete: "cascade" }),
    actorMembershipId: uuid("actor_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    field: text("field"),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    requestCreatedIndex: index("work_request_history_request_created_index").on(table.workRequestId, table.createdAt),
    workspaceCreatedIndex: index("work_request_history_workspace_created_index").on(table.workspaceId, table.createdAt),
  }),
);
