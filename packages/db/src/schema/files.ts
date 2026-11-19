import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { activities } from "./activities.js";
import { leads } from "./leads.js";
import { users } from "./users.js";
import { workRequests } from "./work-requests.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

// These are private CRM objects, never public email assets or calendar attachments.
export const crmFiles = pgTable("crm_files", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  leadId: uuid("lead_id"),
  activityId: uuid("activity_id"),
  workRequestId: uuid("work_request_id"),
  storageKey: uuid("storage_key").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  checksumSha256: text("checksum_sha256").notNull(),
  uploadedByMembershipId: uuid("uploaded_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
  uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedByMembershipId: uuid("archived_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
  storageRemovedAt: timestamp("storage_removed_at", { withTimezone: true }),
}, (table) => ({
  parentCheck: check("crm_files_exactly_one_parent", sql`num_nonnulls(${table.leadId}, ${table.activityId}, ${table.workRequestId}) = 1`),
  sizeCheck: check("crm_files_positive_size", sql`${table.sizeBytes} > 0 and ${table.sizeBytes} <= 9007199254740991`),
  nameCheck: check("crm_files_safe_name_length", sql`octet_length(${table.fileName}) between 1 and 240`),
  checksumCheck: check("crm_files_sha256", sql`${table.checksumSha256} ~ '^[0-9a-f]{64}$'`),
  removedCheck: check("crm_files_removed_only_when_archived", sql`${table.storageRemovedAt} is null or ${table.archivedAt} is not null`),
  leadFk: foreignKey({ name: "crm_files_workspace_lead_fk", columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id] }).onDelete("cascade"),
  activityFk: foreignKey({ name: "crm_files_workspace_activity_fk", columns: [table.workspaceId, table.activityId], foreignColumns: [activities.workspaceId, activities.id] }).onDelete("cascade"),
  workRequestFk: foreignKey({ name: "crm_files_workspace_request_fk", columns: [table.workspaceId, table.workRequestId], foreignColumns: [workRequests.workspaceId, workRequests.id] }).onDelete("cascade"),
  storageUnique: uniqueIndex("crm_files_storage_key_unique").on(table.storageKey),
  leadIndex: index("crm_files_workspace_lead_created_index").on(table.workspaceId, table.leadId, table.createdAt).where(sql`${table.archivedAt} is null`),
  activityIndex: index("crm_files_workspace_activity_created_index").on(table.workspaceId, table.activityId, table.createdAt).where(sql`${table.archivedAt} is null`),
  requestIndex: index("crm_files_workspace_request_created_index").on(table.workspaceId, table.workRequestId, table.createdAt).where(sql`${table.archivedAt} is null`),
  usageIndex: index("crm_files_workspace_storage_index").on(table.workspaceId).where(sql`${table.storageRemovedAt} is null`),
  cleanupIndex: index("crm_files_pending_removal_index").on(table.archivedAt).where(sql`${table.archivedAt} is not null and ${table.storageRemovedAt} is null`),
}));

// Reservations count against quota *before* accepting bytes. Expiry is longer than
// the upload deadline; they survive process restarts without leaking quota forever.
export const crmFileUploadReservations = pgTable("crm_file_upload_reservations", {
  id: uuid("id").primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  leadId: uuid("lead_id"),
  activityId: uuid("activity_id"),
  workRequestId: uuid("work_request_id"),
  reservedBytes: bigint("reserved_bytes", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => ({
  parentCheck: check("crm_file_reservations_exactly_one_parent", sql`num_nonnulls(${table.leadId}, ${table.activityId}, ${table.workRequestId}) = 1`),
  sizeCheck: check("crm_file_reservations_positive_size", sql`${table.reservedBytes} > 0 and ${table.reservedBytes} <= 9007199254740991`),
  leadFk: foreignKey({ name: "crm_file_reservations_workspace_lead_fk", columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id] }).onDelete("cascade"),
  activityFk: foreignKey({ name: "crm_file_reservations_workspace_activity_fk", columns: [table.workspaceId, table.activityId], foreignColumns: [activities.workspaceId, activities.id] }).onDelete("cascade"),
  requestFk: foreignKey({ name: "crm_file_reservations_workspace_request_fk", columns: [table.workspaceId, table.workRequestId], foreignColumns: [workRequests.workspaceId, workRequests.id] }).onDelete("cascade"),
  workspaceIndex: index("crm_file_reservations_workspace_index").on(table.workspaceId, table.expiresAt),
  expiryIndex: index("crm_file_reservations_expiry_index").on(table.expiresAt),
}));
