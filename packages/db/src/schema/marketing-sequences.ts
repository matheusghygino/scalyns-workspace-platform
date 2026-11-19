import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";
import { emailAccounts, emailTemplates } from "./email.js";
import { leads } from "./leads.js";
import { pipelineStages, pipelines } from "./pipelines.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const marketingSequences = pgTable(
  "marketing_sequences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").default("draft").notNull(),
    emailAccountId: uuid("email_account_id").references(() => emailAccounts.id, { onDelete: "set null" }),
    timezone: text("timezone").default("UTC").notNull(),
    sendHour: integer("send_hour").default(9).notNull(),
    sendMinute: integer("send_minute").default(0).notNull(),
    eligibilityPipelineId: uuid("eligibility_pipeline_id").references(() => pipelines.id, { onDelete: "set null" }),
    eligibilityStageId: uuid("eligibility_stage_id").references(() => pipelineStages.id, { onDelete: "set null" }),
    entryWaitDays: integer("entry_wait_days").default(60).notNull(),
    rampUpDays: integer("ramp_up_days").default(7).notNull(),
    initialDailyLimit: integer("initial_daily_limit").default(20).notNull(),
    dailyLimit: integer("daily_limit").default(50).notNull(),
    operationStartedAt: timestamp("operation_started_at", { withTimezone: true }),
    landingUrl: text("landing_url"),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    workspaceStatusIndex: index("marketing_sequences_workspace_status_index").on(table.workspaceId, table.status, table.archivedAt),
  }),
);

export const marketingSequenceSteps = pgTable(
  "marketing_sequence_steps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    sequenceId: uuid("sequence_id").notNull().references(() => marketingSequences.id, { onDelete: "cascade" }),
    stepNo: integer("step_no").notNull(),
    dayOffset: integer("day_offset").notNull(),
    templateId: uuid("template_id").notNull().references(() => emailTemplates.id, { onDelete: "restrict" }),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    sequenceStepUnique: uniqueIndex("marketing_sequence_steps_sequence_step_unique").on(table.sequenceId, table.stepNo),
    sequenceIndex: index("marketing_sequence_steps_sequence_index").on(table.workspaceId, table.sequenceId, table.stepNo),
  }),
);

export const marketingEnrollments = pgTable(
  "marketing_enrollments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    sequenceId: uuid("sequence_id").notNull().references(() => marketingSequences.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
    originOpportunityId: uuid("origin_opportunity_id"),
    enteredAt: timestamp("entered_at", { withTimezone: true }).defaultNow().notNull(),
    eligibleAt: timestamp("eligible_at", { withTimezone: true }).notNull(),
    state: text("state").default("active").notNull(),
    exitReason: text("exit_reason"),
    cycleKey: text("cycle_key").notNull(),
    idempotencyKey: uuid("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    activeUnique: uniqueIndex("marketing_enrollments_active_unique").on(table.workspaceId, table.sequenceId, table.contactId, table.cycleKey).where(sql`${table.state} = 'active'`),
    sequenceStateIndex: index("marketing_enrollments_sequence_state_index").on(table.workspaceId, table.sequenceId, table.state, table.eligibleAt),
    leadIndex: index("marketing_enrollments_lead_index").on(table.workspaceId, table.leadId),
  }),
);

export const marketingSequenceDeliveries = pgTable(
  "marketing_sequence_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    enrollmentId: uuid("enrollment_id").notNull().references(() => marketingEnrollments.id, { onDelete: "cascade" }),
    stepId: uuid("step_id").notNull().references(() => marketingSequenceSteps.id, { onDelete: "restrict" }),
    stepNo: integer("step_no").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    status: text("status").default("scheduled").notNull(),
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    attempt: integer("attempt").default(0).notNull(),
    effectStarted: boolean("effect_started").default(false).notNull(),
    templateSnapshot: jsonb("template_snapshot").$type<{ htmlBody: string | null; subject: string; templateId: string; textBody: string | null }>().notNull(),
    unsubscribeToken: text("unsubscribe_token").notNull(),
    providerMessageId: text("provider_message_id"),
    messageId: uuid("message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    complainedAt: timestamp("complained_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    enrollmentStepUnique: uniqueIndex("marketing_sequence_deliveries_enrollment_step_unique").on(table.enrollmentId, table.stepId),
    unsubscribeUnique: uniqueIndex("marketing_sequence_deliveries_unsubscribe_unique").on(table.unsubscribeToken),
    dueIndex: index("marketing_sequence_deliveries_due_index").on(table.workspaceId, table.status, table.scheduledAt),
    providerMessageIndex: index("marketing_sequence_deliveries_provider_message_index").on(table.workspaceId, table.providerMessageId),
  }),
);

export const marketingSendBudgets = pgTable(
  "marketing_send_budgets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    channel: text("channel").default("email").notNull(),
    day: text("day").notNull(),
    timezone: text("timezone").default("UTC").notNull(),
    limit: integer("limit").notNull(),
    used: integer("used").default(0).notNull(),
    reserved: integer("reserved").default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceDayUnique: uniqueIndex("marketing_send_budgets_workspace_day_unique").on(table.workspaceId, table.channel, table.day, table.timezone),
  }),
);

export const marketingSuppressions = pgTable(
  "marketing_suppressions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    channel: text("channel").default("email").notNull(),
    address: text("address").notNull(),
    reason: text("reason").notNull(),
    source: text("source"),
    createdByMembershipId: uuid("created_by_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceChannelAddressUnique: uniqueIndex("marketing_suppressions_workspace_channel_address_unique").on(table.workspaceId, table.channel, table.address),
  }),
);

export const marketingSequenceEvents = pgTable(
  "marketing_sequence_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    enrollmentId: uuid("enrollment_id").references(() => marketingEnrollments.id, { onDelete: "cascade" }),
    deliveryId: uuid("delivery_id").references(() => marketingSequenceDeliveries.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceTimeIndex: index("marketing_sequence_events_workspace_time_index").on(table.workspaceId, table.occurredAt),
    enrollmentIndex: index("marketing_sequence_events_enrollment_index").on(table.enrollmentId, table.occurredAt),
  }),
);
