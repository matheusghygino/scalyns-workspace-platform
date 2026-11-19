import { boolean, foreignKey, integer, jsonb, pgTable, text, timestamp, uuid, index, uniqueIndex } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { sessions } from "./sessions.js";

export const connectorConfigs = pgTable(
  "connector_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    connectorKey: text("connector_key").notNull(),
    label: text("label").notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
    status: text("status").default("disconnected").notNull(),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    version: integer("version").default(1).notNull(),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    lastTestError: text("last_test_error"),
    credentialTestRequired: boolean("credential_test_required").default(false).notNull(),
    runtimeLeaseToken: uuid("runtime_lease_token"),
    runtimeLeaseUntil: timestamp("runtime_lease_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceConnectorIndex: index("connector_configs_workspace_connector_index").on(table.workspaceId, table.connectorKey),
    workspaceIdentityUnique: uniqueIndex("connector_configs_id_workspace_unique").on(table.id, table.workspaceId),
  }),
);

export const integrationAppGrants = pgTable("integration_app_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
  appKey: text("app_key").notNull(),
  enabled: boolean("enabled").default(false).notNull(),
  capabilities: jsonb("capabilities").$type<string[]>().default([]).notNull(),
  updatedByMembershipId: uuid("updated_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  connectionAppUnique: uniqueIndex("integration_app_grants_connection_app_unique").on(table.connectorConfigId, table.appKey),
  workspaceAppIndex: index("integration_app_grants_workspace_app_index").on(table.workspaceId, table.appKey),
  workspaceConnection: foreignKey({ name: "integration_app_grants_workspace_connection_fk", columns: [table.connectorConfigId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId] }).onDelete("cascade"),
}));

export const integrationOauthStates = pgTable("integration_oauth_states", {
  stateHash: text("state_hash").primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  connectorConfigId: uuid("connector_config_id").notNull().references(() => connectorConfigs.id, { onDelete: "cascade" }),
  membershipId: uuid("membership_id").notNull().references(() => workspaceMemberships.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  connectionVersion: integer("connection_version").notNull(),
  returnApp: text("return_app").default("crm").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  expiresIndex: index("integration_oauth_states_expires_index").on(table.expiresAt),
  workspaceConnection: foreignKey({ name: "integration_oauth_states_workspace_connection_fk", columns: [table.connectorConfigId, table.workspaceId], foreignColumns: [connectorConfigs.id, connectorConfigs.workspaceId] }).onDelete("cascade"),
}));

export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "cascade" }),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token"),
    scope: text("scope"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceProviderIndex: index("oauth_tokens_workspace_provider_index").on(table.workspaceId, table.provider),
  }),
);
