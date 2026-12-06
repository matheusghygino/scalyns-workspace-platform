import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";

export const workspaceOauthGrants = pgTable("workspace_oauth_grants", {
  id: uuid("id").defaultRandom().primaryKey(), providerGrantId: text("provider_grant_id").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  membershipId: uuid("membership_id").notNull().references(() => workspaceMemberships.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull(), clientName: text("client_name").notNull(),
  scopes: jsonb("scopes").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => ({ actor: index("workspace_oauth_grants_actor_idx").on(t.userId, t.workspaceId) }));

/** Provider artifacts use hashed lookup identifiers and encrypted payloads, never raw bearer columns. */
export const oauthArtifacts = pgTable("oauth_artifacts", {
  model: text("model").notNull(), idHash: text("id_hash").notNull(), payloadEncrypted: text("payload_encrypted").notNull(),
  grantId: text("grant_id"), uidHash: text("uid_hash"), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), consumedAt: timestamp("consumed_at", { withTimezone: true }),
}, (t) => ({ pk: primaryKey({ columns: [t.model, t.idHash] }), grant: index("oauth_artifacts_grant_idx").on(t.grantId), expiry: index("oauth_artifacts_expiry_idx").on(t.expiresAt), uid: index("oauth_artifacts_uid_idx").on(t.model, t.uidHash) }));

export const assistantAccessEvents = pgTable("assistant_access_events", {
  id: uuid("id").defaultRandom().primaryKey(), grantId: uuid("grant_id").references(() => workspaceOauthGrants.id, { onDelete: "set null" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }), membershipId: uuid("membership_id").notNull(),
  tool: text("tool").notNull(), toolVersion: text("tool_version").default("0.1").notNull(), correlationId: text("correlation_id").notNull(),
  decision: text("decision").notNull(), outcome: text("outcome").notNull(), recordCount: integer("record_count").default(0).notNull(), elapsedMs: integer("elapsed_ms").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ recent: index("assistant_access_events_grant_time_idx").on(t.grantId, t.createdAt) }));

export const assistantRateBuckets = pgTable("assistant_rate_buckets", { key: text("key").primaryKey(), windowAt: timestamp("window_at", { withTimezone: true }).notNull(), count: integer("count").notNull() });
export const assistantConversations = pgTable("assistant_conversations", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), membershipId: uuid("membership_id").notNull(),
  title: text("title").notNull(), authorizationFingerprint: text("authorization_fingerprint").notNull(),
  leaseToken: uuid("lease_token"), leaseUntil: timestamp("lease_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ actor: index("assistant_conversations_actor_idx").on(t.workspaceId, t.userId, t.updatedAt) }));
export const assistantMessages = pgTable("assistant_messages", {
  id: uuid("id").defaultRandom().primaryKey(), conversationId: uuid("conversation_id").notNull().references(() => assistantConversations.id, { onDelete: "cascade" }),
  role: text("role").notNull(), text: text("text").notNull(), sources: jsonb("sources").$type<Array<{ app: "crm" | "erp" | "workspace"; kind: string; id: string; label: string }>>().default([]).notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ conversation: index("assistant_messages_conversation_idx").on(t.conversationId, t.createdAt) }));
export const assistantUsage = pgTable("assistant_usage", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }), connectionId: uuid("connection_id").notNull(), userId: uuid("user_id").notNull(), model: text("model").notNull(), provider: text("provider").notNull(), day: text("day").notNull(),
  state: text("state").default("reserved").notNull(), reservedTokens: integer("reserved_tokens").notNull(), totalTokens: integer("total_tokens"), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ budget: index("assistant_usage_budget_idx").on(t.connectionId, t.day) }));
export const assistantTurns = pgTable("assistant_turns", {
  id: uuid("id").primaryKey(), conversationId: uuid("conversation_id").notNull().references(() => assistantConversations.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull(), workspaceId: uuid("workspace_id").notNull(), inputHash: text("input_hash").notNull(), state: text("state").default("running").notNull(), attempt: integer("attempt").default(1).notNull(), userMessageId: uuid("user_message_id").references(() => assistantMessages.id, { onDelete: "set null" }), messageId: uuid("message_id"), errorCode: text("error_code"), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
export const assistantActions = pgTable("assistant_actions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  membershipId: uuid("membership_id").notNull(),
  conversationId: uuid("conversation_id").references(() => assistantConversations.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").references(() => assistantMessages.id, { onDelete: "cascade" }),
  channel: text("channel").default("internal").notNull(),
  idempotencyKey: uuid("idempotency_key"),
  evidenceRefs: jsonb("evidence_refs").$type<Array<{ conversationId: string; messageIds: string[] }>>().default([]).notNull(),
  tool: text("tool").notNull(),
  app: text("app").notNull(),
  preview: jsonb("preview").$type<{ title: string; summary: string; details: string[]; warnings: string[] }>().notNull(),
  input: jsonb("input").$type<Record<string, unknown>>().notNull(),
  status: text("status").default("pending").notNull(),
  version: integer("version").default(1).notNull(),
  result: jsonb("result").$type<{ message: string; resourceId?: string; resourceType?: string; results?: Array<Record<string, unknown>> } | null>(),
  resourceId: text("resource_id"),
  resourceType: text("resource_type"),
  errorCode: text("error_code"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ actor: index("assistant_actions_actor_idx").on(t.workspaceId, t.membershipId, t.createdAt), conversation: index("assistant_actions_conversation_idx").on(t.conversationId, t.createdAt), message: index("assistant_actions_message_idx").on(t.messageId) }));
