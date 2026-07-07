import { boolean, jsonb, pgTable, text, timestamp, uuid, index } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";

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
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceConnectorIndex: index("connector_configs_workspace_connector_index").on(table.workspaceId, table.connectorKey),
  }),
);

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
