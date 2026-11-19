import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { communicationChannels } from "./communications.js";
import { contacts } from "./contacts.js";
import { leads } from "./leads.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const smsTemplates = pgTable(
  "sms_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    body: text("body").notNull(),
    variables: jsonb("variables").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    status: text("status").default("draft").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("sms_templates_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
  }),
);

export const smsCampaigns = pgTable(
  "sms_campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id").references(() => communicationChannels.id, { onDelete: "set null" }),
    templateId: uuid("template_id").references(() => smsTemplates.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    body: text("body").notNull(),
    segmentConfig: jsonb("segment_config").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    status: text("status").default("draft").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("sms_campaigns_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
  }),
);

export const smsCampaignRecipients = pgTable(
  "sms_campaign_recipients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").notNull().references(() => smsCampaigns.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    phone: text("phone").notNull(),
    name: text("name"),
    status: text("status").default("pending").notNull(),
    providerMessageId: text("provider_message_id"),
    messageId: uuid("message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    clickCount: integer("click_count").default(0).notNull(),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    replyCount: integer("reply_count").default(0).notNull(),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    error: text("error"),
    errorDetails: jsonb("error_details").$type<Record<string, unknown>>(),
    segmentCount: integer("segment_count").default(1).notNull(),
    characterCount: integer("character_count").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    campaignStatusIndex: index("sms_campaign_recipients_campaign_status_index").on(table.campaignId, table.status),
    workspacePhoneIndex: index("sms_campaign_recipients_workspace_phone_index").on(table.workspaceId, table.phone),
    providerMessageIndex: index("sms_campaign_recipients_provider_message_index").on(table.workspaceId, table.providerMessageId),
  }),
);

export const smsDeliveryJobs = pgTable(
  "sms_delivery_jobs",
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
    lastErrorDetails: jsonb("last_error_details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    runnableIndex: index("sms_delivery_jobs_runnable_index").on(table.status, table.runAfter),
    workspaceIndex: index("sms_delivery_jobs_workspace_index").on(table.workspaceId, table.status),
  }),
);

export const contactSmsPreferences = pgTable(
  "contact_sms_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    phone: text("phone").notNull(),
    marketingOptOut: boolean("marketing_opt_out").default(false).notNull(),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
    source: text("source"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspacePhoneIndex: index("contact_sms_preferences_workspace_phone_index").on(table.workspaceId, table.phone),
    contactIndex: index("contact_sms_preferences_contact_index").on(table.contactId),
  }),
);
