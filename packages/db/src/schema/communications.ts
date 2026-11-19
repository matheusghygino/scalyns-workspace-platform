import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { connectorConfigs } from "./connectors.js";
import { contacts } from "./contacts.js";
import { leads } from "./leads.js";
import { organizations } from "./organizations.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const communicationChannels = pgTable(
  "communication_channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    type: text("type").notNull(),
    label: text("label").notNull(),
    externalId: text("external_id"),
    address: text("address"),
    status: text("status").default("connected").notNull(),
    capabilities: jsonb("capabilities").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceProviderIndex: index("communication_channels_workspace_provider_index").on(table.workspaceId, table.provider, table.archivedAt),
    connectorExternalIndex: index("communication_channels_connector_external_index").on(table.connectorConfigId, table.externalId),
  }),
);

export const communicationConversations = pgTable(
  "communication_conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    title: text("title"),
    status: text("status").default("open").notNull(),
    participants: jsonb("participants").$type<Array<{ phone?: string; name?: string }>>().default(sql`'[]'::jsonb`).notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    assignedToMembershipId: uuid("assigned_to_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    leadLinkSource: text("lead_link_source").default("inferred").notNull(),
    unreadCount: integer("unread_count").default(0).notNull(),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    syncState: jsonb("sync_state").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceLastActivityIndex: index("communication_conversations_workspace_last_activity_index").on(table.workspaceId, table.lastActivityAt),
    workspaceIdentity: uniqueIndex("communication_conversations_workspace_id_unique").on(table.workspaceId, table.id),
    providerExternalIndex: index("communication_conversations_provider_external_index").on(table.workspaceId, table.provider, table.externalId),
    contactIndex: index("communication_conversations_contact_index").on(table.contactId),
    leadIndex: index("communication_conversations_lead_index").on(table.leadId),
  }),
);

export const communicationIdentities = pgTable(
  "communication_identities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    displayName: text("display_name"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    phone: text("phone"),
    email: text("email"),
    avatarUrl: text("avatar_url"),
    source: text("source"),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    providerExternalUnique: uniqueIndex("communication_identities_provider_external_unique").on(table.workspaceId, table.provider, table.externalId),
    phoneIndex: index("communication_identities_phone_index").on(table.workspaceId, table.phone),
    contactIndex: index("communication_identities_contact_index").on(table.contactId),
  }),
);

export const communicationConversationParticipants = pgTable(
  "communication_conversation_participants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").notNull().references(() => communicationConversations.id, { onDelete: "cascade" }),
    identityId: uuid("identity_id").references(() => communicationIdentities.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    externalId: text("external_id"),
    role: text("role").default("participant").notNull(),
    displayName: text("display_name"),
    address: text("address"),
    addressType: text("address_type"),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    conversationAddressUnique: uniqueIndex("communication_conversation_participants_conversation_address_unique").on(table.conversationId, table.provider, table.address),
    conversationIndex: index("communication_conversation_participants_conversation_index").on(table.conversationId),
    identityIndex: index("communication_conversation_participants_identity_index").on(table.identityId),
  }),
);

export const communicationMessages = pgTable(
  "communication_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => communicationConversations.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    direction: text("direction").notNull(),
    status: text("status").notNull(),
    fromAddress: text("from_address"),
    toAddresses: jsonb("to_addresses").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    body: text("body"),
    providerUserId: text("provider_user_id"),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    error: text("error"),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    conversationCreatedIndex: index("communication_messages_conversation_created_index").on(table.conversationId, table.createdAt),
    providerExternalIndex: index("communication_messages_provider_external_index").on(table.workspaceId, table.provider, table.externalId),
  }),
);

export const communicationCalls = pgTable(
  "communication_calls",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => communicationConversations.id, { onDelete: "set null" }),
    channelId: uuid("channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    direction: text("direction").notNull(),
    status: text("status").notNull(),
    participants: jsonb("participants").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    durationSeconds: integer("duration_seconds"),
    providerUserId: text("provider_user_id"),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    content: jsonb("content").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    contentStatus: text("content_status"),
    contentFetchedAt: timestamp("content_fetched_at", { withTimezone: true }),
    contentError: text("content_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceCreatedIndex: index("communication_calls_workspace_created_index").on(table.workspaceId, table.createdAt),
    conversationStartedIndex: index("communication_calls_conversation_started_index").on(table.conversationId, table.startedAt),
    providerExternalIndex: index("communication_calls_provider_external_index").on(table.workspaceId, table.provider, table.externalId),
  }),
);

export const communicationEvents = pgTable(
  "communication_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    connectorConfigId: uuid("connector_config_id").references(() => connectorConfigs.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    eventType: text("event_type").notNull(),
    externalId: text("external_id"),
    conversationId: uuid("conversation_id").references(() => communicationConversations.id, { onDelete: "set null" }),
    messageId: uuid("message_id").references(() => communicationMessages.id, { onDelete: "set null" }),
    callId: uuid("call_id").references(() => communicationCalls.id, { onDelete: "set null" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceEventIndex: index("communication_events_workspace_event_index").on(table.workspaceId, table.provider, table.eventType, table.createdAt),
    providerExternalIndex: index("communication_events_provider_external_index").on(table.workspaceId, table.provider, table.externalId),
  }),
);
