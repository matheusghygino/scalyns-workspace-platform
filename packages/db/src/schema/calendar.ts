import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { activities } from "./activities.js";
import { sessions } from "./sessions.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const calendarConnections = pgTable("calendar_connections", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  membershipId: uuid("membership_id").notNull().references(() => workspaceMemberships.id, { onDelete: "cascade" }),
  provider: text("provider").default("google").notNull(),
  accountLabel: text("account_label"),
  refreshTokenEncrypted: text("refresh_token_encrypted"),
  calendarId: text("calendar_id"),
  calendarName: text("calendar_name"),
  enabled: boolean("enabled").default(true).notNull(),
  status: text("status").default("unconfigured").notNull(),
  lastErrorCode: text("last_error_code"),
  syncToken: text("sync_token"),
  pullPageToken: text("pull_page_token"),
  pullSyncToken: text("pull_sync_token"),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastReconciledAt: timestamp("last_reconciled_at", { withTimezone: true }),
  nextPollAt: timestamp("next_poll_at", { withTimezone: true }).defaultNow().notNull(),
  leaseToken: uuid("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  membershipUnique: uniqueIndex("calendar_connections_membership_unique").on(table.workspaceId, table.membershipId, table.provider),
  pollIndex: index("calendar_connections_poll_index").on(table.nextPollAt),
}));

export const calendarOauthStates = pgTable("calendar_oauth_states", {
  stateHash: text("state_hash").primaryKey(),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  membershipId: uuid("membership_id").notNull().references(() => workspaceMemberships.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ expiresIndex: index("calendar_oauth_states_expires_index").on(table.expiresAt) }));

export const calendarEventLinks = pgTable("calendar_event_links", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
  activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id").notNull(),
  eventId: text("event_id").notNull(),
  generation: integer("generation").default(1).notNull(),
  state: text("state").default("pending").notNull(),
  etag: text("etag"),
  lastSyncedVersion: integer("last_synced_version"),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>(),
  lastErrorCode: text("last_error_code"),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  activityUnique: uniqueIndex("calendar_event_links_activity_unique").on(table.connectionId, table.activityId, table.calendarId),
  eventUnique: uniqueIndex("calendar_event_links_event_unique").on(table.connectionId, table.calendarId, table.eventId),
  activityIndex: index("calendar_event_links_activity_index").on(table.workspaceId, table.activityId),
}));

export const calendarJobs = pgTable("calendar_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
  activityId: uuid("activity_id").references(() => activities.id, { onDelete: "cascade" }),
  activityVersion: integer("activity_version"),
  kind: text("kind").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  state: text("state").default("pending").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  runAt: timestamp("run_at", { withTimezone: true }).defaultNow().notNull(),
  leaseToken: uuid("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  lastErrorCode: text("last_error_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  dedupeUnique: uniqueIndex("calendar_jobs_dedupe_unique").on(table.dedupeKey),
  claimIndex: index("calendar_jobs_claim_index").on(table.state, table.runAt, table.leaseUntil),
  connectionIndex: index("calendar_jobs_connection_index").on(table.connectionId, table.state),
}));

export const calendarWatches = pgTable("calendar_watches", {
  id: uuid("id").primaryKey(),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  resourceId: text("resource_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  state: text("state").default("pending").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ connectionIndex: index("calendar_watches_connection_index").on(table.connectionId, table.expiresAt) }));

export const calendarConflicts = pgTable("calendar_conflicts", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").notNull().references(() => calendarConnections.id, { onDelete: "cascade" }),
  linkId: uuid("link_id").notNull().references(() => calendarEventLinks.id, { onDelete: "cascade" }),
  activityId: uuid("activity_id").notNull().references(() => activities.id, { onDelete: "cascade" }),
  fields: jsonb("fields").$type<string[]>().notNull(),
  base: jsonb("base").$type<Record<string, unknown>>().notNull(),
  crm: jsonb("crm").$type<Record<string, unknown>>().notNull(),
  google: jsonb("google").$type<Record<string, unknown>>().notNull(),
  activityVersion: integer("activity_version").notNull(),
  remoteEtag: text("remote_etag").notNull(),
  state: text("state").default("open").notNull(),
  resolution: jsonb("resolution").$type<Record<string, "crm" | "google">>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (table) => ({
  openLinkUnique: uniqueIndex("calendar_conflicts_open_link_unique").on(table.linkId).where(sql`${table.state} = 'open'`),
  memberListIndex: index("calendar_conflicts_connection_state_index").on(table.connectionId, table.state),
}));
