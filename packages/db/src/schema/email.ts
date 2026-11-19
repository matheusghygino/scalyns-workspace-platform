import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";
import { leads } from "./leads.js";
import { organizations } from "./organizations.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const emailAccounts = pgTable(
  "email_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    ownerMembershipId: uuid("owner_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    provider: text("provider").default("smtp_imap").notNull(),
    email: text("email").notNull(),
    displayName: text("display_name"),
    replyTo: text("reply_to"),
    status: text("status").default("disconnected").notNull(),
    smtpHost: text("smtp_host"),
    smtpPort: integer("smtp_port"),
    smtpSecure: boolean("smtp_secure").default(true).notNull(),
    smtpUsername: text("smtp_username"),
    smtpPassword: text("smtp_password"),
    imapHost: text("imap_host"),
    imapPort: integer("imap_port"),
    imapSecure: boolean("imap_secure").default(true).notNull(),
    imapUsername: text("imap_username"),
    imapPassword: text("imap_password"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceTypeIndex: index("email_accounts_workspace_type_index").on(table.workspaceId, table.type, table.archivedAt),
    ownerIndex: index("email_accounts_owner_index").on(table.ownerMembershipId),
  }),
);

export const emailThreads = pgTable(
  "email_threads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
    subject: text("subject"),
    normalizedSubject: text("normalized_subject"),
    participants: jsonb("participants").$type<Array<{ email: string; name?: string }>>().default(sql`'[]'::jsonb`).notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    folder: text("folder").default("inbox").notNull(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceLastMessageIndex: index("email_threads_workspace_last_message_index").on(table.workspaceId, table.lastMessageAt),
    accountIndex: index("email_threads_account_index").on(table.emailAccountId),
    contactIndex: index("email_threads_contact_index").on(table.contactId),
    leadIndex: index("email_threads_lead_index").on(table.leadId),
  }),
);

export const emailMessages = pgTable(
  "email_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
    threadId: uuid("thread_id").references(() => emailThreads.id, { onDelete: "set null" }),
    direction: text("direction").notNull(),
    status: text("status").notNull(),
    providerMessageId: text("provider_message_id"),
    messageIdHeader: text("message_id_header"),
    inReplyTo: text("in_reply_to"),
    references: text("references"),
    fromEmail: text("from_email").notNull(),
    fromName: text("from_name"),
    toRecipients: jsonb("to_recipients").$type<Array<{ email: string; name?: string }>>().default(sql`'[]'::jsonb`).notNull(),
    ccRecipients: jsonb("cc_recipients").$type<Array<{ email: string; name?: string }>>().default(sql`'[]'::jsonb`).notNull(),
    bccRecipients: jsonb("bcc_recipients").$type<Array<{ email: string; name?: string }>>().default(sql`'[]'::jsonb`).notNull(),
    subject: text("subject"),
    textBody: text("text_body"),
    htmlBody: text("html_body"),
    folder: text("folder").default("inbox").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceCreatedIndex: index("email_messages_workspace_created_index").on(table.workspaceId, table.createdAt),
    workspaceFolderIndex: index("email_messages_workspace_folder_index").on(table.workspaceId, table.folder, table.createdAt),
    threadIndex: index("email_messages_thread_index").on(table.threadId, table.createdAt),
    accountIndex: index("email_messages_account_index").on(table.emailAccountId),
    providerMessageIndex: index("email_messages_provider_message_index").on(table.workspaceId, table.providerMessageId),
  }),
);

export const emailTemplates = pgTable(
  "email_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    subject: text("subject").notNull(),
    textBody: text("text_body"),
    htmlBody: text("html_body"),
    editorType: text("editor_type").default("code").notNull(),
    designJson: jsonb("design_json").$type<Record<string, unknown>>(),
    previewText: text("preview_text"),
    folderName: text("folder_name"),
    variables: jsonb("variables").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    status: text("status").default("draft").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("email_templates_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
  }),
);

export const emailCampaigns = pgTable(
  "email_campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
    templateId: uuid("template_id").references(() => emailTemplates.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    subject: text("subject").notNull(),
    segmentConfig: jsonb("segment_config").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    status: text("status").default("draft").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    resendUnopenedAfterHours: integer("resend_unopened_after_hours"),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("email_campaigns_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
  }),
);

export const emailCampaignRecipients = pgTable(
  "email_campaign_recipients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").notNull().references(() => emailCampaigns.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    name: text("name"),
    status: text("status").default("pending").notNull(),
    providerMessageId: text("provider_message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    delayedAt: timestamp("delayed_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    complainedAt: timestamp("complained_at", { withTimezone: true }),
    heldAt: timestamp("held_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    error: text("error"),
    resendOfRecipientId: uuid("resend_of_recipient_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    campaignStatusIndex: index("email_campaign_recipients_campaign_status_index").on(table.campaignId, table.status),
    workspaceEmailIndex: index("email_campaign_recipients_workspace_email_index").on(table.workspaceId, table.email),
    providerMessageIndex: index("email_campaign_recipients_provider_message_index").on(table.workspaceId, table.providerMessageId),
  }),
);

export const emailEvents = pgTable(
  "email_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
    messageId: uuid("message_id").references(() => emailMessages.id, { onDelete: "set null" }),
    campaignId: uuid("campaign_id").references(() => emailCampaigns.id, { onDelete: "set null" }),
    campaignRecipientId: uuid("campaign_recipient_id").references(() => emailCampaignRecipients.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceEventIndex: index("email_events_workspace_event_index").on(table.workspaceId, table.eventType, table.createdAt),
  }),
);

export const emailDeliveryJobs = pgTable(
  "email_delivery_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    status: text("status").default("pending").notNull(),
    runAfter: timestamp("run_after", { withTimezone: true }).defaultNow().notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(3).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    runnableIndex: index("email_delivery_jobs_runnable_index").on(table.status, table.runAfter),
    workspaceIndex: index("email_delivery_jobs_workspace_index").on(table.workspaceId, table.status),
  }),
);

export const contactEmailPreferences = pgTable(
  "contact_email_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    marketingOptOut: boolean("marketing_opt_out").default(false).notNull(),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
    source: text("source"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceEmailIndex: index("contact_email_preferences_workspace_email_index").on(table.workspaceId, table.email),
    contactIndex: index("contact_email_preferences_contact_index").on(table.contactId),
  }),
);
