import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { activityTags } from "./activity-tags.js";
import { contacts } from "./contacts.js";
import { leads } from "./leads.js";
import { organizations } from "./organizations.js";
import { teams } from "./teams.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    type: text("type").default("task").notNull(),
    status: text("status").default("pending").notNull(),
    priority: text("priority").default("medium").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    startAt: timestamp("start_at", { withTimezone: true }),
    endAt: timestamp("end_at", { withTimezone: true }),
    timezone: text("timezone").default("UTC").notNull(),
    allDay: boolean("all_day").default(false).notNull(),
    visibility: text("visibility").$type<"workspace" | "team" | "personal">().default("personal").notNull(),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "restrict" }),
    reminderMinutes: jsonb("reminder_minutes").$type<number[]>().default(sql`'[]'::jsonb`).notNull(),
    reminderChannel: text("reminder_channel").$type<"none" | "local" | "google">().default("none").notNull(),
    calendarSyncEnabled: boolean("calendar_sync_enabled").default(false).notNull(),
    version: integer("version").default(1).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedByMembershipId: uuid("completed_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    ownerMembershipId: uuid("owner_membership_id").notNull().references(() => workspaceMemberships.id, { onDelete: "restrict" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    contactIndex: index("activities_workspace_contact_index").on(table.workspaceId, table.contactId),
    leadIndex: index("activities_workspace_lead_index").on(table.workspaceId, table.leadId),
    organizationIndex: index("activities_workspace_organization_index").on(table.workspaceId, table.organizationId),
    ownerStatusDueIndex: index("activities_workspace_owner_status_due_index").on(table.workspaceId, table.ownerMembershipId, table.status, table.dueAt),
    priorityIndex: index("activities_workspace_priority_index").on(table.workspaceId, table.priority),
    statusDueIndex: index("activities_workspace_status_due_index").on(table.workspaceId, table.status, table.dueAt),
    typeIndex: index("activities_workspace_type_index").on(table.workspaceId, table.type),
    workspaceArchivedIndex: index("activities_workspace_archived_index").on(table.workspaceId, table.archivedAt),
    scheduleIndex: index("activities_workspace_start_index").on(table.workspaceId, table.startAt),
    visibilityIndex: index("activities_workspace_visibility_team_index").on(table.workspaceId, table.visibility, table.teamId),
  }),
);

export const activityTagLinks = pgTable(
  "activity_tag_links",
  {
    activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id").notNull().references(() => activityTags.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  },
  (table) => ({
    activityTagUnique: uniqueIndex("activity_tag_links_activity_tag_unique").on(table.activityId, table.tagId),
    workspaceTagIndex: index("activity_tag_links_workspace_tag_index").on(table.workspaceId, table.tagId),
  }),
);
