import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";
import { leads } from "./leads.js";
import { organizations } from "./organizations.js";
import { sessions } from "./sessions.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

/** A thin client grouping for social accounts. Organizations are the canonical
 * CRM client; standalone rows cover clients that do not exist as organizations. */
export const socialClients = pgTable(
  "social_clients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    timezone: text("timezone").default("UTC").notNull(),
    color: text("color"),
    status: text("status").default("active").notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceIdentity: uniqueIndex("social_clients_id_workspace_unique").on(
      table.id,
      table.workspaceId,
    ),
    workspaceOrganization: uniqueIndex("social_clients_workspace_organization_unique")
      .on(table.workspaceId, table.organizationId)
      .where(sql`${table.organizationId} is not null`),
    workspaceStatusIndex: index("social_clients_workspace_status_index").on(
      table.workspaceId,
      table.status,
      table.archivedAt,
    ),
    workspaceNameIndex: index("social_clients_workspace_name_index").on(
      table.workspaceId,
      table.name,
    ),
  }),
);

/** One OAuth authorization. A single Meta authorization can expose many Pages
 * and Instagram business accounts, so credentials live here and accounts point
 * to the connection that produced them. */
export const socialConnections = pgTable(
  "social_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalUserId: text("external_user_id").notNull(),
    label: text("label").notNull(),
    accessTokenEncrypted: text("access_token_encrypted").notNull(),
    refreshTokenEncrypted: text("refresh_token_encrypted"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scopes: text("scopes"),
    status: text("status").default("connected").notNull(),
    lastRefreshedAt: timestamp("last_refreshed_at", { withTimezone: true }),
    lastError: text("last_error"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    connectedByMembershipId: uuid("connected_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    providerUserUnique: uniqueIndex("social_connections_provider_user_unique").on(
      table.workspaceId,
      table.provider,
      table.externalUserId,
    ),
    workspaceIdentity: uniqueIndex("social_connections_id_workspace_unique").on(
      table.id,
      table.workspaceId,
    ),
    workspaceStatusIndex: index("social_connections_workspace_status_index").on(
      table.workspaceId,
      table.status,
      table.archivedAt,
    ),
  }),
);

export const socialAccounts = pgTable(
  "social_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    socialClientId: uuid("social_client_id").notNull(),
    platform: text("platform").notNull(),
    externalAccountId: text("external_account_id").notNull(),
    username: text("username"),
    displayName: text("display_name"),
    avatarUrl: text("avatar_url"),
    accountType: text("account_type"),
    accessTokenEncrypted: text("access_token_encrypted"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    status: text("status").default("connected").notNull(),
    capabilities: jsonb("capabilities")
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastEngagementAt: timestamp("last_engagement_at", { withTimezone: true }),
    lastError: text("last_error"),
    connectedByMembershipId: uuid("connected_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    externalUnique: uniqueIndex("social_accounts_platform_external_unique").on(
      table.workspaceId,
      table.platform,
      table.externalAccountId,
    ),
    workspaceIdentity: uniqueIndex("social_accounts_id_workspace_unique").on(
      table.id,
      table.workspaceId,
    ),
    clientIndex: index("social_accounts_workspace_client_index").on(
      table.workspaceId,
      table.socialClientId,
      table.platform,
      table.archivedAt,
    ),
    connectionIndex: index("social_accounts_connection_index").on(table.connectionId),
    workspaceConnection: foreignKey({
      name: "social_accounts_workspace_connection_fk",
      columns: [table.connectionId, table.workspaceId],
      foreignColumns: [socialConnections.id, socialConnections.workspaceId],
    }).onDelete("cascade"),
    workspaceClient: foreignKey({
      name: "social_accounts_workspace_client_fk",
      columns: [table.socialClientId, table.workspaceId],
      foreignColumns: [socialClients.id, socialClients.workspaceId],
    }).onDelete("restrict"),
  }),
);

/** Objects are uploaded by the CRM and must be reachable by the social
 * platforms. The local adapter serves HMAC-signed public URLs; S3 uses the
 * configured public bucket base URL. */
export const socialMediaAssets = pgTable(
  "social_media_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    storageProvider: text("storage_provider").notNull(),
    storageKey: text("storage_key").notNull(),
    publicUrl: text("public_url"),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    checksumSha256: text("checksum_sha256").notNull(),
    width: integer("width"),
    height: integer("height"),
    durationSeconds: integer("duration_seconds"),
    status: text("status").default("ready").notNull(),
    uploadedByMembershipId: uuid("uploaded_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    storageUnique: uniqueIndex("social_media_assets_storage_key_unique").on(table.storageKey),
    workspaceIdentity: uniqueIndex("social_media_assets_id_workspace_unique").on(
      table.id,
      table.workspaceId,
    ),
    workspaceCreatedIndex: index("social_media_assets_workspace_created_index")
      .on(table.workspaceId, table.createdAt)
      .where(sql`${table.archivedAt} is null`),
  }),
);

export const socialPosts = pgTable(
  "social_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    socialClientId: uuid("social_client_id").notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    title: text("title"),
    body: text("body"),
    firstComment: text("first_comment"),
    linkUrl: text("link_url"),
    status: text("status").default("draft").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    timezone: text("timezone").default("UTC").notNull(),
    approvedByMembershipId: uuid("approved_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectedByMembershipId: uuid("rejected_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    version: integer("version").default(1).notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceIdentity: uniqueIndex("social_posts_id_workspace_unique").on(
      table.id,
      table.workspaceId,
    ),
    workspaceScheduleIndex: index("social_posts_workspace_schedule_index").on(
      table.workspaceId,
      table.status,
      table.scheduledAt,
    ),
    clientIndex: index("social_posts_workspace_client_created_index").on(
      table.workspaceId,
      table.socialClientId,
      table.createdAt,
    ),
    workspaceClient: foreignKey({
      name: "social_posts_workspace_client_fk",
      columns: [table.socialClientId, table.workspaceId],
      foreignColumns: [socialClients.id, socialClients.workspaceId],
    }).onDelete("restrict"),
  }),
);

export const socialPostTargets = pgTable(
  "social_post_targets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    postId: uuid("post_id").notNull(),
    accountId: uuid("account_id").notNull(),
    platform: text("platform").notNull(),
    format: text("format").notNull(),
    status: text("status").default("pending").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    externalPostId: text("external_post_id"),
    permalink: text("permalink"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    attemptCount: integer("attempt_count").default(0).notNull(),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    providerMetadata: jsonb("provider_metadata")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    targetUnique: uniqueIndex("social_post_targets_post_account_unique").on(
      table.postId,
      table.accountId,
    ),
    workspaceIdentity: uniqueIndex("social_post_targets_id_workspace_unique").on(
      table.id,
      table.workspaceId,
    ),
    scheduleIndex: index("social_post_targets_workspace_status_schedule_index").on(
      table.workspaceId,
      table.status,
      table.scheduledAt,
    ),
    accountIndex: index("social_post_targets_workspace_account_created_index").on(
      table.workspaceId,
      table.accountId,
      table.createdAt,
    ),
    workspacePost: foreignKey({
      name: "social_post_targets_workspace_post_fk",
      columns: [table.postId, table.workspaceId],
      foreignColumns: [socialPosts.id, socialPosts.workspaceId],
    }).onDelete("cascade"),
    workspaceAccount: foreignKey({
      name: "social_post_targets_workspace_account_fk",
      columns: [table.accountId, table.workspaceId],
      foreignColumns: [socialAccounts.id, socialAccounts.workspaceId],
    }).onDelete("restrict"),
  }),
);

export const socialPostMedia = pgTable(
  "social_post_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    postId: uuid("post_id").notNull(),
    assetId: uuid("asset_id").notNull(),
    position: integer("position").default(0).notNull(),
    role: text("role").default("image").notNull(),
    altText: text("alt_text"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    positionUnique: uniqueIndex("social_post_media_post_position_unique").on(
      table.postId,
      table.position,
    ),
    workspacePost: foreignKey({
      name: "social_post_media_workspace_post_fk",
      columns: [table.postId, table.workspaceId],
      foreignColumns: [socialPosts.id, socialPosts.workspaceId],
    }).onDelete("cascade"),
    workspaceAsset: foreignKey({
      name: "social_post_media_workspace_asset_fk",
      columns: [table.assetId, table.workspaceId],
      foreignColumns: [socialMediaAssets.id, socialMediaAssets.workspaceId],
    }).onDelete("restrict"),
  }),
);

export const socialEngagementItems = pgTable(
  "social_engagement_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    socialClientId: uuid("social_client_id").notNull(),
    accountId: uuid("account_id").notNull(),
    postTargetId: uuid("post_target_id").references(() => socialPostTargets.id, {
      onDelete: "set null",
    }),
    platform: text("platform").notNull(),
    type: text("type").notNull(),
    externalId: text("external_id").notNull(),
    externalParentId: text("external_parent_id"),
    externalPostId: text("external_post_id"),
    permalink: text("permalink"),
    authorExternalId: text("author_external_id"),
    authorName: text("author_name"),
    authorAvatarUrl: text("author_avatar_url"),
    body: text("body"),
    rating: integer("rating"),
    status: text("status").default("unread").notNull(),
    assignedToMembershipId: uuid("assigned_to_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    rawPayload: jsonb("raw_payload")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    externalUnique: uniqueIndex("social_engagement_platform_external_unique").on(
      table.workspaceId,
      table.platform,
      table.externalId,
    ),
    workspaceIdentity: uniqueIndex("social_engagement_items_id_workspace_unique").on(
      table.id,
      table.workspaceId,
    ),
    inboxIndex: index("social_engagement_workspace_status_received_index").on(
      table.workspaceId,
      table.status,
      table.receivedAt,
    ),
    accountIndex: index("social_engagement_workspace_account_received_index").on(
      table.workspaceId,
      table.accountId,
      table.receivedAt,
    ),
    clientTypeIndex: index("social_engagement_workspace_client_type_index").on(
      table.workspaceId,
      table.socialClientId,
      table.type,
      table.status,
    ),
    workspaceClient: foreignKey({
      name: "social_engagement_workspace_client_fk",
      columns: [table.socialClientId, table.workspaceId],
      foreignColumns: [socialClients.id, socialClients.workspaceId],
    }).onDelete("restrict"),
    workspaceAccount: foreignKey({
      name: "social_engagement_workspace_account_fk",
      columns: [table.accountId, table.workspaceId],
      foreignColumns: [socialAccounts.id, socialAccounts.workspaceId],
    }).onDelete("cascade"),
  }),
);

export const socialEngagementReplies = pgTable(
  "social_engagement_replies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    body: text("body").notNull(),
    externalId: text("external_id"),
    status: text("status").default("pending").notNull(),
    sentByMembershipId: uuid("sent_by_membership_id").references(() => workspaceMemberships.id, {
      onDelete: "set null",
    }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceItem: foreignKey({
      name: "social_engagement_replies_workspace_item_fk",
      columns: [table.itemId, table.workspaceId],
      foreignColumns: [socialEngagementItems.id, socialEngagementItems.workspaceId],
    }).onDelete("cascade"),
    itemCreatedIndex: index("social_engagement_replies_item_created_index").on(
      table.itemId,
      table.createdAt,
    ),
  }),
);

export const socialJobs = pgTable(
  "social_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    state: text("state").default("pending").notNull(),
    requestKey: text("request_key").notNull(),
    runAfter: timestamp("run_after", { withTimezone: true }).defaultNow().notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(8).notNull(),
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    accountId: uuid("account_id"),
    postId: uuid("post_id"),
    targetId: uuid("target_id"),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    result: jsonb("result")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    lastErrorCode: text("last_error_code"),
    correlationId: uuid("correlation_id").defaultRandom().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    requestUnique: uniqueIndex("social_jobs_workspace_request_unique").on(
      table.workspaceId,
      table.requestKey,
    ),
    claimIndex: index("social_jobs_state_run_after_lease_index").on(
      table.state,
      table.runAfter,
      table.leaseUntil,
    ),
    workspaceCreatedIndex: index("social_jobs_workspace_created_index").on(
      table.workspaceId,
      table.createdAt,
    ),
  }),
);

export const socialWebhookEvents = pgTable(
  "social_webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    objectType: text("object_type"),
    dedupeKey: text("dedupe_key").notNull(),
    signatureVerified: boolean("signature_verified").default(false).notNull(),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    status: text("status").default("pending").notNull(),
    error: text("error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => ({
    dedupeUnique: uniqueIndex("social_webhook_events_provider_dedupe_unique").on(
      table.provider,
      table.dedupeKey,
    ),
    pendingIndex: index("social_webhook_events_status_received_index").on(
      table.status,
      table.receivedAt,
    ),
    workspaceIndex: index("social_webhook_events_workspace_received_index").on(
      table.workspaceId,
      table.receivedAt,
    ),
  }),
);

export const socialOauthStates = pgTable(
  "social_oauth_states",
  {
    stateHash: text("state_hash").primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => workspaceMemberships.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    codeVerifierEncrypted: text("code_verifier_encrypted"),
    returnUrl: text("return_url"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    expiryIndex: index("social_oauth_states_expiry_index").on(table.expiresAt),
  }),
);

/** The callback stores the user token and every accessible account here. The
 * browser only sees account metadata until an administrator confirms which
 * accounts to connect and to which client. */
export const socialAccountDiscoveries = pgTable(
  "social_account_discoveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalUserId: text("external_user_id").notNull(),
    label: text("label").notNull(),
    accessTokenEncrypted: text("access_token_encrypted").notNull(),
    refreshTokenEncrypted: text("refresh_token_encrypted"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scopes: text("scopes"),
    accounts: jsonb("accounts")
      .$type<Array<Record<string, unknown>>>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(
      () => workspaceMemberships.id,
      { onDelete: "set null" },
    ),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceCreatedIndex: index("social_account_discoveries_workspace_created_index").on(
      table.workspaceId,
      table.createdAt,
    ),
    expiryIndex: index("social_account_discoveries_expiry_index").on(table.expiresAt),
  }),
);

export const socialSyncStates = pgTable(
  "social_sync_states",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull(),
    kind: text("kind").notNull(),
    cursor: text("cursor"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    accountKindUnique: uniqueIndex("social_sync_states_account_kind_unique").on(
      table.accountId,
      table.kind,
    ),
    workspaceAccount: foreignKey({
      name: "social_sync_states_workspace_account_fk",
      columns: [table.accountId, table.workspaceId],
      foreignColumns: [socialAccounts.id, socialAccounts.workspaceId],
    }).onDelete("cascade"),
  }),
);
