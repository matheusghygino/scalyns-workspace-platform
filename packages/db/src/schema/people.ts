import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";
import { teams } from "./teams.js";
import { users } from "./users.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    fullName: text("full_name").notNull(),
    primaryEmail: text("primary_email"),
    primaryPhone: text("primary_phone"),
    avatarUrl: text("avatar_url"),
    employeeType: text("employee_type").default("full_time").notNull(),
    employeeStatus: text("employee_status").default("active").notNull(),
    hireDate: timestamp("hire_date", { withTimezone: true }),
    terminationDate: timestamp("termination_date", { withTimezone: true }),
    department: text("department"),
    position: text("position"),
    primaryTeamId: uuid("primary_team_id").references(() => teams.id, { onDelete: "set null" }),
    supervisorEmployeeId: uuid("supervisor_employee_id"),
    linkedUserId: uuid("linked_user_id").references(() => users.id, { onDelete: "set null" }),
    linkedContactId: uuid("linked_contact_id").references(() => contacts.id, { onDelete: "set null" }),
    performanceScore: text("performance_score").default("0").notNull(),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceArchivedIndex: index("employees_workspace_archived_index").on(table.workspaceId, table.archivedAt),
    workspaceNameIndex: index("employees_workspace_name_index").on(table.workspaceId, table.fullName),
    workspaceStatusIndex: index("employees_workspace_status_index").on(table.workspaceId, table.employeeStatus),
    workspaceTeamIndex: index("employees_workspace_team_index").on(table.workspaceId, table.primaryTeamId),
  }),
);

export const employeeFeedbacks = pgTable(
  "employee_feedbacks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    authorMembershipId: uuid("author_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    type: text("type").default("note").notNull(),
    comment: text("comment").notNull(),
    visibility: text("visibility").default("manager_only").notNull(),
    feedbackDate: timestamp("feedback_date", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    employeeCreatedIndex: index("employee_feedbacks_employee_created_index").on(table.employeeId, table.createdAt),
    workspaceCreatedIndex: index("employee_feedbacks_workspace_created_index").on(table.workspaceId, table.createdAt),
  }),
);

export const employeeReviews = pgTable(
  "employee_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    reviewerMembershipId: uuid("reviewer_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    period: text("period").notNull(),
    overallScore: text("overall_score").default("0").notNull(),
    comments: text("comments"),
    status: text("status").default("draft").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    employeeCreatedIndex: index("employee_reviews_employee_created_index").on(table.employeeId, table.createdAt),
    workspaceStatusIndex: index("employee_reviews_workspace_status_index").on(table.workspaceId, table.status),
  }),
);

export const employeeAttendanceRecords = pgTable(
  "employee_attendance_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    recordedByMembershipId: uuid("recorded_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    recordDate: timestamp("record_date", { withTimezone: true }).notNull(),
    status: text("status").default("present").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    employeeDateIndex: index("employee_attendance_employee_date_index").on(table.employeeId, table.recordDate),
    workspaceDateIndex: index("employee_attendance_workspace_date_index").on(table.workspaceId, table.recordDate),
    workspaceStatusIndex: index("employee_attendance_workspace_status_index").on(table.workspaceId, table.status),
  }),
);

export const teamFeedbacks = pgTable(
  "team_feedbacks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    teamId: uuid("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
    authorMembershipId: uuid("author_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    type: text("type").default("note").notNull(),
    comment: text("comment").notNull(),
    visibility: text("visibility").default("manager_only").notNull(),
    feedbackDate: timestamp("feedback_date", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    teamCreatedIndex: index("team_feedbacks_team_created_index").on(table.teamId, table.createdAt),
    workspaceCreatedIndex: index("team_feedbacks_workspace_created_index").on(table.workspaceId, table.createdAt),
  }),
);
