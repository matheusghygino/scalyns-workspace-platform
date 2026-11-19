import * as z from "zod/v4";
import type { AssistantScope } from "./assistant.js";
import { automationDefinitionInput, emailTemplateArchiveInput, emailTemplateCreateInput, emailTemplateUpdateInput } from "./automation.js";
import { marketingEnrollmentCancelInput, marketingEnrollmentCreateInput, marketingSequenceCreateInput, marketingSequenceTarget, marketingSequenceUpdateInput } from "./marketing-sequences.js";

export const assistantCommandNames = [
  "crm_prepare_contact_create",
  "crm_prepare_lead_create",
  "crm_prepare_lead_note",
  "crm_prepare_lead_update",
  "crm_prepare_activity_create",
  "crm_prepare_activity_update",
  "crm_prepare_activity_complete",
  "crm_prepare_pipeline_create",
  "crm_prepare_pipeline_update",
  "crm_prepare_pipeline_archive",
  "crm_prepare_stage_create",
  "crm_prepare_stage_update",
  "crm_prepare_stage_archive",
  "crm_prepare_email_campaign_draft",
  "crm_prepare_email_campaign_update",
  "crm_prepare_email_campaign_cancel",
  "crm_prepare_sms_campaign_draft",
  "crm_prepare_sms_campaign_update",
  "crm_prepare_sms_campaign_cancel",
  "crm_prepare_report_actions",
  "crm_prepare_automation_draft",
  "crm_prepare_automation_update",
  "crm_prepare_automation_activate",
  "crm_prepare_automation_pause",
  "crm_prepare_automation_archive",
  "crm_prepare_email_template_create",
  "crm_prepare_email_template_update",
  "crm_prepare_email_template_archive",
  "crm_prepare_marketing_sequence_create",
  "crm_prepare_marketing_sequence_update",
  "crm_prepare_marketing_sequence_activate",
  "crm_prepare_marketing_sequence_pause",
  "crm_prepare_marketing_sequence_archive",
  "crm_prepare_marketing_enrollment_create",
  "crm_prepare_marketing_enrollment_cancel",
  "erp_prepare_quote_draft",
  "erp_prepare_order_draft",
  "erp_prepare_expense_draft",
  "erp_prepare_invoice_draft",
] as const;
export type AssistantCommandName = typeof assistantCommandNames[number];

export const assistantActionStatuses = ["pending", "applying", "applied", "discarded", "failed", "expired"] as const;
export type AssistantActionStatus = typeof assistantActionStatuses[number];

export interface AssistantActionPreview {
  title: string;
  summary: string;
  details: string[];
  warnings: string[];
}
export interface AssistantActionResult {
  message: string;
  resourceId?: string;
  resourceType?: string;
}
export interface AssistantActionEvidenceRef {
  conversationId: string;
  messageIds: string[];
}
export interface AssistantPendingAction {
  id: string;
  tool: AssistantCommandName;
  app: "crm" | "erp";
  preview: AssistantActionPreview;
  status: AssistantActionStatus;
  version: number;
  expiresAt: string;
  result: AssistantActionResult | null;
  errorCode: string | null;
  evidenceRefs: AssistantActionEvidenceRef[];
}

const uuid = z.uuid();
const currency = z.string().regex(/^[A-Z]{3}$/);
const money = z.union([z.number().finite().nonnegative(), z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/)]);
const dateTime = z.iso.datetime({ offset: true });
const activityType = z.enum(["task", "call", "meeting", "email_followup", "note", "visit"]);
const priority = z.enum(["low", "medium", "high", "urgent"]);
const line = z.strictObject({
  itemId: uuid.optional(),
  lineType: z.enum(["product", "service", "custom"]).optional(),
  name: z.string().trim().min(1).max(255),
  description: z.string().max(1000).optional(),
  quantity: z.number().int().positive().max(100_000).default(1),
  unitPrice: money,
  discountAmount: money.optional(),
  discountPercent: z.number().finite().min(0).max(100).optional(),
});

const leadFields = {
  description: z.string().max(5000).optional(),
  ownerMembershipId: uuid.optional(),
  stageId: uuid.optional(),
  title: z.string().trim().min(1).max(500).optional(),
  valueAmount: money.optional(),
  valueCurrency: currency.optional(),
};
const contactEmail = z.strictObject({ email: z.string().email(), label: z.string().max(80).optional(), isPrimary: z.boolean().optional() });
const contactPhone = z.strictObject({ phone: z.string().trim().min(1).max(80), label: z.string().max(80).optional(), isPrimary: z.boolean().optional() });
const contactAddress = z.strictObject({ label: z.string().max(80).optional(), street: z.string().max(255).optional(), city: z.string().max(120).optional(), state: z.string().max(120).optional(), country: z.string().max(120).optional(), postalCode: z.string().max(40).optional(), isPrimary: z.boolean().optional() });
const contactCreate = z.strictObject({
  type: z.enum(["person", "organization"]).default("person"),
  fullName: z.string().trim().min(1).max(255).optional(),
  firstName: z.string().trim().min(1).max(120).optional(),
  lastName: z.string().trim().min(1).max(120).optional(),
  primaryEmail: z.string().email().optional(),
  primaryPhone: z.string().trim().min(1).max(80).optional(),
  organizationId: uuid.optional(),
  ownerMembershipId: uuid.optional(),
  emails: z.array(contactEmail).max(20).default([]),
  phones: z.array(contactPhone).max(20).default([]),
  addresses: z.array(contactAddress).max(10).default([]),
  tags: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  customFields: z.record(z.string(), z.unknown()).default({}),
  forceDuplicate: z.boolean().default(false),
}).refine((value) => value.type === "organization" || Boolean(value.fullName ?? value.firstName ?? value.lastName), "person_contact_requires_name")
  .refine((value) => value.type === "organization" || Boolean(value.primaryEmail || value.emails.length || value.primaryPhone || value.phones.length || value.organizationId || value.addresses.some((address) => address.street || address.city)), "person_contact_requires_identifier");
const leadCreate = z.strictObject({
  title: z.string().trim().min(1).max(500),
  pipelineId: uuid,
  stageId: uuid,
  primaryContactId: uuid.optional(),
  contactLinks: z.array(z.strictObject({ contactId: uuid, role: z.enum(["primary", "influencer", "decision_maker", "other"]).default("other") })).max(50).default([]),
  organizationId: uuid.optional(),
  ownerMembershipId: uuid.optional(),
  description: z.string().max(5000).optional(),
  source: z.string().trim().min(1).max(255).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  valueAmount: money.optional(),
  valueCurrency: currency.optional(),
  scheduledAt: dateTime.nullable().optional(),
  customFields: z.record(z.string(), z.unknown()).default({}),
});
const activityFields = {
  contactId: uuid.optional(),
  description: z.string().max(5000).optional(),
  dueAt: dateTime.optional(),
  leadId: uuid.optional(),
  ownerMembershipId: uuid.optional(),
  priority: priority.optional(),
  title: z.string().trim().min(1).max(255).optional(),
  type: activityType.optional(),
};
const pipelineVisibility = z.enum(["workspace", "team", "personal"]);
const stageType = z.enum(["open", "won", "lost", "archived"]);
const campaignSegment = z.strictObject({ allContacts: z.boolean().optional(), allLeads: z.boolean().optional(), contactIds: z.array(uuid).max(500).optional(), contactTags: z.array(z.string().trim().min(1).max(80)).max(50).optional(), leadIds: z.array(uuid).max(500).optional(), leadTags: z.array(z.string().trim().min(1).max(80)).max(50).optional(), ownerMembershipId: uuid.optional(), pipelineId: uuid.optional(), stageId: uuid.optional() });
const automationAction = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("create_activity"), title: z.string().trim().min(1).max(255), activityType: activityType.optional(), dueInMinutes: z.number().int().min(0).max(525_600).optional(), priority: priority.optional(), description: z.string().max(5000).optional() }),
  z.strictObject({ type: z.literal("create_note"), body: z.string().trim().min(1).max(5000) }),
  z.strictObject({ type: z.literal("move_stage"), stageId: uuid }),
  z.strictObject({ type: z.literal("update_lead"), description: z.string().max(5000).optional(), addTags: z.array(z.string().trim().min(1).max(80)).max(20).optional() }),
  z.strictObject({ type: z.literal("send_sms"), channelId: uuid, content: z.string().trim().min(1).max(1600) }),
  z.strictObject({ type: z.literal("send_email"), accountId: uuid, templateId: uuid.optional(), subject: z.string().trim().min(1).max(255).optional(), textBody: z.string().max(20_000).optional() }).refine((value) => value.templateId || (value.subject && value.textBody), "email_template_or_content_required"),
]);
const automationTarget = z.strictObject({ automationId: uuid });
const legacyAutomationTrigger = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("manual") }),
  z.strictObject({ type: z.literal("lead.created"), pipelineId: uuid.optional() }),
  z.strictObject({ type: z.literal("lead.status_changed"), pipelineId: uuid.optional(), status: z.literal("won") }),
]);
const automationDraftInput = z.union([
  z.strictObject({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1000).optional(),
    definition: automationDefinitionInput,
  }),
  z.strictObject({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1000).optional(),
    trigger: legacyAutomationTrigger,
    actions: z.array(automationAction).min(1).max(10),
  }),
]);
const automationUpdate = z.strictObject({
  automationId: uuid,
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(1000).optional(),
  definition: automationDefinitionInput.optional(),
  expectedVersion: z.int().positive().optional(),
}).refine((value) => value.name !== undefined || value.description !== undefined || value.definition !== undefined, "at_least_one_field");
const emailCampaignUpdate = z.strictObject({
  campaignId: uuid,
  emailAccountId: uuid.optional(),
  templateId: uuid.optional(),
  name: z.string().trim().min(1).max(255).optional(),
  subject: z.string().trim().min(1).max(500).optional(),
  segmentConfig: campaignSegment.optional(),
  resendUnopenedAfterHours: z.int().positive().max(8760).optional(),
}).refine((value) => Object.keys(value).some((key) => key !== "campaignId"), "at_least_one_field");
const smsCampaignUpdate = z.strictObject({
  campaignId: uuid,
  name: z.string().trim().min(1).max(255).optional(),
  body: z.string().trim().min(1).max(1600).optional(),
  channelId: uuid.optional(),
  templateId: uuid.optional(),
  segmentConfig: campaignSegment.extend({ country: z.enum(["US", "BR"]).optional() }).optional(),
}).refine((value) => Object.keys(value).some((key) => key !== "campaignId"), "at_least_one_field");
const campaignTarget = z.strictObject({ campaignId: uuid });

export const assistantCommands = {
  crm_prepare_contact_create: {
    app: "crm" as const,
    description: "Prepare a new CRM contact. Potential duplicates require an explicit duplicate override before the contact is created.",
    input: contactCreate,
  },
  crm_prepare_lead_create: {
    app: "crm" as const,
    description: "Prepare a new CRM opportunity card in an authorized pipeline stage. The card is created only after confirmation.",
    input: leadCreate,
  },
  crm_prepare_lead_note: {
    app: "crm" as const,
    description: "Prepare a note for an authorized CRM opportunity. The note is only written after the user confirms the prepared action.",
    input: z.strictObject({ leadId: uuid, body: z.string().trim().min(1).max(5000) }),
  },
  crm_prepare_lead_update: {
    app: "crm" as const,
    description: "Prepare an update to authorized fields of a CRM opportunity. Stage moves and owner changes may trigger notifications, automations and pipeline effects. The update is only written after confirmation.",
    input: z.strictObject({ leadId: uuid, ...leadFields, expectedUpdatedAt: z.iso.datetime({ offset: true }).optional() }).refine((value) => Object.keys(value).filter((key) => key !== "leadId" && key !== "expectedUpdatedAt").length > 0, "at_least_one_field"),
  },
  crm_prepare_activity_create: {
    app: "crm" as const,
    description: "Prepare a CRM activity for an authorized lead, contact or the current user. The activity is only created after confirmation.",
    input: z.strictObject({ ...activityFields, title: z.string().trim().min(1).max(255) }),
  },
  crm_prepare_activity_update: {
    app: "crm" as const,
    description: "Prepare changes to an authorized CRM activity, such as title, due date, priority or description. The update is only written after confirmation.",
    input: z.strictObject({ activityId: uuid, description: z.string().max(5000).optional(), dueAt: dateTime.optional(), priority: priority.optional(), title: z.string().trim().min(1).max(255).optional(), expectedVersion: z.int().positive().optional() }).refine((value) => Object.keys(value).length > 1, "at_least_one_field"),
  },
  crm_prepare_activity_complete: {
    app: "crm" as const,
    description: "Prepare completion of an authorized CRM activity. Completion is only written after confirmation and may trigger completion automations.",
    input: z.strictObject({ activityId: uuid }),
  },
  crm_prepare_pipeline_create: {
    app: "crm" as const,
    description: "Prepare creation of a CRM pipeline. It is created only after confirmation and is limited to workspace administrators.",
    input: z.strictObject({ name: z.string().trim().min(1).max(255), description: z.string().max(2000).optional(), color: z.string().max(80).optional(), icon: z.string().max(80).optional(), visibility: pipelineVisibility.default("workspace") }),
  },
  crm_prepare_pipeline_update: {
    app: "crm" as const,
    description: "Prepare a structural update to a CRM pipeline. The change is written only after confirmation.",
    input: z.strictObject({ pipelineId: uuid, name: z.string().trim().min(1).max(255).optional(), description: z.string().max(2000).optional(), color: z.string().max(80).optional(), icon: z.string().max(80).optional(), expectedUpdatedAt: dateTime.optional() }).refine((value) => Object.keys(value).some((key) => !["pipelineId", "expectedUpdatedAt"].includes(key)), "at_least_one_field"),
  },
  crm_prepare_pipeline_archive: {
    app: "crm" as const,
    description: "Prepare archival of a non-default CRM pipeline. This does not archive its cards.",
    input: z.strictObject({ pipelineId: uuid, expectedUpdatedAt: dateTime.optional() }),
  },
  crm_prepare_stage_create: {
    app: "crm" as const,
    description: "Prepare creation of a pipeline stage. The stage is created only after confirmation.",
    input: z.strictObject({ pipelineId: uuid, name: z.string().trim().min(1).max(255), color: z.string().max(80).optional(), order: z.int().min(0).max(1_000_000).optional(), probability: z.int().min(0).max(100).optional(), type: stageType.optional() }),
  },
  crm_prepare_stage_update: {
    app: "crm" as const,
    description: "Prepare changes to a pipeline stage, including order. The change is written only after confirmation.",
    input: z.strictObject({ stageId: uuid, name: z.string().trim().min(1).max(255).optional(), color: z.string().max(80).optional(), order: z.int().min(0).max(1_000_000).optional(), probability: z.int().min(0).max(100).optional(), type: stageType.optional(), expectedUpdatedAt: dateTime.optional() }).refine((value) => Object.keys(value).some((key) => !["stageId", "expectedUpdatedAt"].includes(key)), "at_least_one_field"),
  },
  crm_prepare_stage_archive: {
    app: "crm" as const,
    description: "Prepare archival of an empty, non-terminal pipeline stage.",
    input: z.strictObject({ stageId: uuid, expectedUpdatedAt: dateTime.optional() }),
  },
  crm_prepare_email_campaign_draft: {
    app: "crm" as const,
    description: "Prepare an email marketing campaign as a draft. This tool never schedules, tests or sends email.",
    input: z.strictObject({ emailAccountId: uuid, templateId: uuid, name: z.string().trim().min(1).max(255), subject: z.string().trim().min(1).max(500), segmentConfig: campaignSegment, resendUnopenedAfterHours: z.int().positive().max(8760).optional() }),
  },
  crm_prepare_sms_campaign_draft: {
    app: "crm" as const,
    description: "Prepare an SMS marketing campaign as a draft. This tool never schedules, tests or sends SMS.",
    input: z.strictObject({ channelId: uuid, templateId: uuid.optional(), name: z.string().trim().min(1).max(255), body: z.string().trim().min(1).max(1600), segmentConfig: campaignSegment.extend({ country: z.enum(["US", "BR"]).optional() }) }),
  },
  crm_prepare_report_actions: {
    app: "crm" as const,
    description: "Prepare pending CRM actions from an authorized daily report. Without a reportId, use the latest ready report. Only pending actions are included. Nothing is applied until confirmation.",
    input: z.strictObject({ reportId: uuid.optional(), actionIds: z.array(uuid).max(100).optional(), expectedVersions: z.array(z.strictObject({ id: uuid, version: z.int().positive() })).max(100).optional() }),
  },
  crm_prepare_automation_draft: {
    app: "crm" as const,
    description: "Prepare an inactive CRM automation draft. Use definition for the full builder: triggers including lost, conditions, waits, branches and actions. The automation is created as a draft and is never activated by this tool.",
    input: automationDraftInput,
  },
  crm_prepare_automation_update: {
    app: "crm" as const,
    description: "Prepare changes to a non-active automation, including its full definition. The change is written only after confirmation.",
    input: automationUpdate,
  },
  crm_prepare_automation_activate: {
    app: "crm" as const,
    description: "Prepare activation of a CRM automation after validating its definition, email accounts and Quo SMS channels. Activation is written only after explicit confirmation.",
    input: automationTarget,
  },
  crm_prepare_automation_pause: {
    app: "crm" as const,
    description: "Prepare pausing an active CRM automation. The change is written only after confirmation.",
    input: automationTarget,
  },
  crm_prepare_automation_archive: {
    app: "crm" as const,
    description: "Prepare archival of a CRM automation. The automation is written only after confirmation.",
    input: automationTarget,
  },
  crm_prepare_email_template_create: {
    app: "crm" as const,
    description: "Prepare a new email template as a draft. HTML is sanitized, no campaign is created and nothing is sent.",
    input: emailTemplateCreateInput,
  },
  crm_prepare_email_template_update: {
    app: "crm" as const,
    description: "Prepare an update to an existing email template. HTML is sanitized, no campaign is created and nothing is sent.",
    input: emailTemplateUpdateInput,
  },
  crm_prepare_email_template_archive: {
    app: "crm" as const,
    description: "Prepare archival of an email template. Nothing is sent and existing campaigns are not changed.",
    input: emailTemplateArchiveInput,
  },
  crm_prepare_marketing_sequence_create: {
    app: "crm" as const,
    description: "Prepare a marketing sequence as a draft. A sequence defines the entry wait and email steps; nothing is activated or sent until separate confirmation.",
    input: marketingSequenceCreateInput,
  },
  crm_prepare_marketing_sequence_update: {
    app: "crm" as const,
    description: "Prepare changes to a non-active marketing sequence, including its steps and send rules.",
    input: marketingSequenceUpdateInput,
  },
  crm_prepare_marketing_sequence_activate: {
    app: "crm" as const,
    description: "Prepare activation of a marketing sequence after validating its account, templates, timezone and unsubscribe links.",
    input: marketingSequenceTarget,
  },
  crm_prepare_marketing_sequence_pause: {
    app: "crm" as const,
    description: "Prepare pausing an active marketing sequence. Scheduled deliveries remain pending until resumed or cancelled.",
    input: marketingSequenceTarget,
  },
  crm_prepare_marketing_sequence_archive: {
    app: "crm" as const,
    description: "Prepare archival of a marketing sequence, cancelling its pending deliveries.",
    input: marketingSequenceTarget,
  },
  crm_prepare_marketing_enrollment_create: {
    app: "crm" as const,
    description: "Prepare enrollment of an authorized lead in a marketing sequence. The 60-day wait starts at the enrollment entry date; nothing is sent immediately.",
    input: marketingEnrollmentCreateInput,
  },
  crm_prepare_marketing_enrollment_cancel: {
    app: "crm" as const,
    description: "Prepare cancellation of one marketing enrollment and its pending deliveries.",
    input: marketingEnrollmentCancelInput,
  },
  crm_prepare_email_campaign_update: {
    app: "crm" as const,
    description: "Prepare an update to a draft email marketing campaign. This tool never schedules, tests or sends email.",
    input: emailCampaignUpdate,
  },
  crm_prepare_email_campaign_cancel: {
    app: "crm" as const,
    description: "Prepare cancellation of an email marketing campaign. Pending deliveries are cancelled only after confirmation.",
    input: campaignTarget,
  },
  crm_prepare_sms_campaign_update: {
    app: "crm" as const,
    description: "Prepare an update to a draft SMS marketing campaign. This tool never schedules, tests or sends SMS.",
    input: smsCampaignUpdate,
  },
  crm_prepare_sms_campaign_cancel: {
    app: "crm" as const,
    description: "Prepare cancellation of an SMS marketing campaign. Pending deliveries are cancelled only after confirmation.",
    input: campaignTarget,
  },
  erp_prepare_quote_draft: {
    app: "erp" as const,
    description: "Prepare a draft ERP quote for an authorized customer and catalog lines. Totals are calculated by the server. The quote is only created after confirmation.",
    input: z.strictObject({ customerId: uuid, currency: currency.optional(), notes: z.string().max(5000).optional(), terms: z.string().max(5000).optional(), lines: z.array(line).min(1).max(100) }),
  },
  erp_prepare_order_draft: {
    app: "erp" as const,
    description: "Prepare a draft ERP order for an authorized customer and catalog lines. Totals are calculated by the server. The order is only created after confirmation.",
    input: z.strictObject({ customerId: uuid, quoteId: uuid.optional(), currency: currency.optional(), notes: z.string().max(5000).optional(), terms: z.string().max(5000).optional(), lines: z.array(line).min(1).max(100) }),
  },
  erp_prepare_expense_draft: {
    app: "erp" as const,
    description: "Prepare a draft ERP expense. The expense is created in draft status only after confirmation and does not record a payment.",
    input: z.strictObject({ description: z.string().trim().min(1).max(1000), amount: money, currency: currency.optional(), vendorId: uuid.optional(), categoryId: uuid.optional(), issueDate: z.iso.date().optional(), dueDate: z.iso.date().optional(), notes: z.string().max(5000).optional(), referenceNumber: z.string().max(120).optional() }),
  },
  erp_prepare_invoice_draft: {
    app: "erp" as const,
    description: "Prepare a draft ERP invoice for an authorized customer and catalog lines. Totals are calculated by the server. The invoice is not issued or sent by this tool.",
    input: z.strictObject({ customerId: uuid, orderId: uuid.optional(), currency: currency.optional(), dueDate: z.iso.date().optional(), notes: z.string().max(5000).optional(), terms: z.string().max(5000).optional(), lines: z.array(line).min(1).max(100) }),
  },
} as const;

export type AssistantCommandDefinition = (typeof assistantCommands)[AssistantCommandName];
export function isAssistantCommandName(name: string): name is AssistantCommandName {
  return Object.hasOwn(assistantCommands, name);
}
export function assistantCommandInputJsonSchema(name: AssistantCommandName) {
  return z.toJSONSchema(assistantCommands[name].input, { target: "draft-7" });
}

export const assistantCommandScopes: Record<AssistantCommandName, AssistantScope> = {
  crm_prepare_contact_create: "crm.actions.write",
  crm_prepare_lead_create: "crm.actions.write",
  crm_prepare_lead_note: "crm.leads.write",
  crm_prepare_lead_update: "crm.leads.write",
  crm_prepare_activity_create: "crm.activities.write",
  crm_prepare_activity_update: "crm.activities.write",
  crm_prepare_activity_complete: "crm.activities.write",
  crm_prepare_pipeline_create: "crm.actions.write",
  crm_prepare_pipeline_update: "crm.actions.write",
  crm_prepare_pipeline_archive: "crm.actions.write",
  crm_prepare_stage_create: "crm.actions.write",
  crm_prepare_stage_update: "crm.actions.write",
  crm_prepare_stage_archive: "crm.actions.write",
  crm_prepare_email_campaign_draft: "crm.actions.write",
  crm_prepare_email_campaign_update: "crm.actions.write",
  crm_prepare_email_campaign_cancel: "crm.actions.write",
  crm_prepare_sms_campaign_draft: "crm.actions.write",
  crm_prepare_sms_campaign_update: "crm.actions.write",
  crm_prepare_sms_campaign_cancel: "crm.actions.write",
  crm_prepare_report_actions: "crm.leads.write",
  crm_prepare_automation_draft: "crm.automations.write",
  crm_prepare_automation_update: "crm.actions.write",
  crm_prepare_automation_activate: "crm.actions.write",
  crm_prepare_automation_pause: "crm.actions.write",
  crm_prepare_automation_archive: "crm.actions.write",
  crm_prepare_email_template_create: "crm.actions.write",
  crm_prepare_email_template_update: "crm.actions.write",
  crm_prepare_email_template_archive: "crm.actions.write",
  crm_prepare_marketing_sequence_create: "crm.marketing.manage",
  crm_prepare_marketing_sequence_update: "crm.marketing.manage",
  crm_prepare_marketing_sequence_activate: "crm.marketing.send",
  crm_prepare_marketing_sequence_pause: "crm.marketing.manage",
  crm_prepare_marketing_sequence_archive: "crm.marketing.manage",
  crm_prepare_marketing_enrollment_create: "crm.marketing.send",
  crm_prepare_marketing_enrollment_cancel: "crm.marketing.send",
  erp_prepare_quote_draft: "erp.quotes.write",
  erp_prepare_order_draft: "erp.orders.write",
  erp_prepare_expense_draft: "erp.expenses.write",
  erp_prepare_invoice_draft: "erp.invoices.write",
};
export function requiredAssistantCommandScopes(name: AssistantCommandName): AssistantScope[] { return [assistantCommandScopes[name]]; }

/** Low-risk direct writes exposed to ChatGPT through MCP. Bulk report actions and financial postings stay out. */
export const assistantMcpWrites = {
  crm_add_lead_note: { command: "crm_prepare_lead_note", description: "Add a note to an authorized CRM opportunity. Use only when the user explicitly asks to record a note.", idempotent: false },
  crm_update_lead: { command: "crm_prepare_lead_update", description: "Update allowlisted fields of an authorized CRM opportunity. Moving stages or changing owners can trigger automations and notifications.", idempotent: true },
  crm_create_activity: { command: "crm_prepare_activity_create", description: "Create an activity for an authorized CRM lead, contact or the current user.", idempotent: false },
  crm_update_activity: { command: "crm_prepare_activity_update", description: "Update the title, due date, priority or description of an authorized CRM activity.", idempotent: true },
  crm_complete_activity: { command: "crm_prepare_activity_complete", description: "Complete an authorized CRM activity. Completion can trigger automations.", idempotent: true },
  crm_create_automation_draft: { command: "crm_prepare_automation_draft", description: "Create an inactive CRM automation draft. This never activates the automation.", idempotent: false },
  erp_create_quote_draft: { command: "erp_prepare_quote_draft", description: "Create an ERP quote in draft status. Totals are calculated by the server and nothing is sent.", idempotent: false },
  erp_create_order_draft: { command: "erp_prepare_order_draft", description: "Create an ERP order in draft status. Totals are calculated by the server and nothing is sent.", idempotent: false },
  erp_create_invoice_draft: { command: "erp_prepare_invoice_draft", description: "Create an ERP invoice in draft status. The invoice is not issued, sent or paid.", idempotent: false },
  erp_create_expense_draft: { command: "erp_prepare_expense_draft", description: "Create an ERP expense in draft status. No payment is recorded.", idempotent: false },
} as const;
export type AssistantMcpWriteName = keyof typeof assistantMcpWrites;
export const assistantMcpWriteNames = Object.keys(assistantMcpWrites) as AssistantMcpWriteName[];
export function isAssistantMcpWriteName(name: string): name is AssistantMcpWriteName { return Object.hasOwn(assistantMcpWrites, name); }
export function assistantMcpWriteCommand(name: AssistantMcpWriteName): AssistantCommandName { return assistantMcpWrites[name].command; }
export function assistantMcpWriteInput(name: AssistantMcpWriteName) { return assistantCommands[assistantMcpWriteCommand(name)].input; }
export function assistantMcpWriteScopes(name: AssistantMcpWriteName) { return requiredAssistantCommandScopes(assistantMcpWriteCommand(name)); }

/**
 * Confirmed MCP actions are intentionally separate from legacy direct writes.
 * The caller must first persist a preview, then explicitly apply that exact
 * version. This is the write boundary used by external report workflows.
 */
const confirmedCrmCommands = [
  "crm_prepare_contact_create",
  "crm_prepare_lead_create",
  "crm_prepare_lead_note",
  "crm_prepare_lead_update",
  "crm_prepare_activity_create",
  "crm_prepare_activity_update",
  "crm_prepare_activity_complete",
  "crm_prepare_pipeline_create",
  "crm_prepare_pipeline_update",
  "crm_prepare_pipeline_archive",
  "crm_prepare_stage_create",
  "crm_prepare_stage_update",
  "crm_prepare_stage_archive",
  "crm_prepare_email_campaign_draft",
  "crm_prepare_email_campaign_update",
  "crm_prepare_email_campaign_cancel",
  "crm_prepare_sms_campaign_draft",
  "crm_prepare_sms_campaign_update",
  "crm_prepare_sms_campaign_cancel",
  "crm_prepare_automation_draft",
  "crm_prepare_automation_update",
  "crm_prepare_automation_activate",
  "crm_prepare_automation_pause",
  "crm_prepare_automation_archive",
  "crm_prepare_email_template_create",
  "crm_prepare_email_template_update",
  "crm_prepare_email_template_archive",
  "crm_prepare_marketing_sequence_create",
  "crm_prepare_marketing_sequence_update",
  "crm_prepare_marketing_sequence_activate",
  "crm_prepare_marketing_sequence_pause",
  "crm_prepare_marketing_sequence_archive",
  "crm_prepare_marketing_enrollment_create",
  "crm_prepare_marketing_enrollment_cancel",
] as const;
export type ConfirmedCrmCommandName = typeof confirmedCrmCommands[number];
export function isConfirmedCrmCommandName(name: string): name is ConfirmedCrmCommandName {
  return (confirmedCrmCommands as readonly string[]).includes(name);
}

const confirmedPrepareInput = z.discriminatedUnion("command", [
  z.strictObject({ command: z.literal("crm_prepare_contact_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_contact_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_lead_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_lead_note"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_note.input }),
  z.strictObject({ command: z.literal("crm_prepare_lead_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_activity_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_activity_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_activity_complete"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_complete.input }),
  z.strictObject({ command: z.literal("crm_prepare_pipeline_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_pipeline_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_pipeline_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_pipeline_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_pipeline_archive"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_pipeline_archive.input }),
  z.strictObject({ command: z.literal("crm_prepare_stage_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_stage_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_stage_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_stage_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_stage_archive"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_stage_archive.input }),
  z.strictObject({ command: z.literal("crm_prepare_email_campaign_draft"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_campaign_draft.input }),
  z.strictObject({ command: z.literal("crm_prepare_email_campaign_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_campaign_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_email_campaign_cancel"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_campaign_cancel.input }),
  z.strictObject({ command: z.literal("crm_prepare_sms_campaign_draft"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_sms_campaign_draft.input }),
  z.strictObject({ command: z.literal("crm_prepare_sms_campaign_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_sms_campaign_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_sms_campaign_cancel"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_sms_campaign_cancel.input }),
  z.strictObject({ command: z.literal("crm_prepare_automation_draft"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_draft.input }),
  z.strictObject({ command: z.literal("crm_prepare_automation_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_automation_activate"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_activate.input }),
  z.strictObject({ command: z.literal("crm_prepare_automation_pause"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_pause.input }),
  z.strictObject({ command: z.literal("crm_prepare_automation_archive"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_archive.input }),
  z.strictObject({ command: z.literal("crm_prepare_email_template_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_template_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_email_template_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_template_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_email_template_archive"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_template_archive.input }),
  z.strictObject({ command: z.literal("crm_prepare_marketing_sequence_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_marketing_sequence_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_update.input }),
  z.strictObject({ command: z.literal("crm_prepare_marketing_sequence_activate"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_activate.input }),
  z.strictObject({ command: z.literal("crm_prepare_marketing_sequence_pause"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_pause.input }),
  z.strictObject({ command: z.literal("crm_prepare_marketing_sequence_archive"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_archive.input }),
  z.strictObject({ command: z.literal("crm_prepare_marketing_enrollment_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_enrollment_create.input }),
  z.strictObject({ command: z.literal("crm_prepare_marketing_enrollment_cancel"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_enrollment_cancel.input }),
]);
const quoEvidenceRef = z.strictObject({ conversationId: uuid, messageIds: z.array(uuid).min(1).max(50) });
const confirmedBatchItem = z.union([
  z.strictObject({ command: z.literal("crm_prepare_contact_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_contact_create.input, evidenceRefs: z.array(quoEvidenceRef).max(20).optional() }),
  z.strictObject({ command: z.literal("crm_prepare_lead_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_create.input, evidenceRefs: z.array(quoEvidenceRef).max(20).optional() }),
  z.strictObject({ command: z.literal("crm_prepare_lead_note"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_note.input, evidenceRefs: z.array(quoEvidenceRef).max(20).optional() }),
  z.strictObject({ command: z.literal("crm_prepare_lead_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_update.input, evidenceRefs: z.array(quoEvidenceRef).max(20).optional() }),
  z.strictObject({ command: z.literal("crm_prepare_activity_create"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_create.input, evidenceRefs: z.array(quoEvidenceRef).max(20).optional() }),
  z.strictObject({ command: z.literal("crm_prepare_activity_update"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_update.input, evidenceRefs: z.array(quoEvidenceRef).max(20).optional() }),
  z.strictObject({ command: z.literal("crm_prepare_activity_complete"), idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_complete.input, evidenceRefs: z.array(quoEvidenceRef).max(20).optional() }),
]);

export const assistantMcpConfirmedActions = {
  crm_prepare_confirmed_action: {
    description: "Prepare a CRM write and return a persisted preview. Do not apply it until the user has reviewed the preview. Reuse idempotencyKey when retrying the same request.",
    input: confirmedPrepareInput,
  },
  crm_prepare_contact_create: {
    description: "Prepare a CRM contact creation. Returns a persisted preview; nothing is created until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_contact_create.input }),
  },
  crm_prepare_lead_create: {
    description: "Prepare a CRM opportunity card creation in an authorized pipeline stage. Returns a persisted preview; nothing is created until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_create.input }),
  },
  crm_prepare_lead_note: {
    description: "Prepare a note for an authorized CRM opportunity. Returns a persisted preview; nothing is written until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_note.input }),
  },
  crm_prepare_lead_update: {
    description: "Prepare an update to an authorized CRM opportunity. Returns a persisted preview; nothing is changed until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_lead_update.input }),
  },
  crm_prepare_activity_create: {
    description: "Prepare a CRM activity creation. Returns a persisted preview; nothing is created until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_create.input }),
  },
  crm_prepare_activity_update: {
    description: "Prepare an update to an authorized CRM activity. Returns a persisted preview; nothing is changed until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_update.input }),
  },
  crm_prepare_activity_complete: {
    description: "Prepare completion of an authorized CRM activity. Returns a persisted preview; nothing is completed until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_activity_complete.input }),
  },
  crm_prepare_automation_create: {
    description: "Prepare a CRM automation as a draft. Use definition for the full builder: triggers including lost, conditions, waits, branches, cross-pipeline moves and actions. Returns a persisted preview; nothing is activated until crm_apply_confirmed_action is called after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_draft.input }),
  },
  crm_prepare_automation_update: {
    description: "Prepare changes to a non-active automation, including its full definition. Returns a persisted preview; apply with crm_apply_confirmed_action after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_update.input }),
  },
  crm_prepare_automation_activate: {
    description: "Prepare activation of an automation after validating its definition, email accounts and Quo SMS channels. Apply only after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_activate.input }),
  },
  crm_prepare_automation_pause: {
    description: "Prepare pausing an active automation. Apply with crm_apply_confirmed_action after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_pause.input }),
  },
  crm_prepare_automation_archive: {
    description: "Prepare archival of an automation. Apply with crm_apply_confirmed_action after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_automation_archive.input }),
  },
  crm_prepare_email_template_create: {
    description: "Prepare a new email template as a draft. The HTML is sanitized, no campaign is created and nothing is sent. Apply only after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_template_create.input }),
  },
  crm_prepare_email_template_update: {
    description: "Prepare an update to an existing email template. The HTML is sanitized, no campaign is created and nothing is sent. Apply only after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_template_update.input }),
  },
  crm_prepare_email_template_archive: {
    description: "Prepare archival of an email template. Nothing is sent. Apply only after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_template_archive.input }),
  },
  crm_prepare_marketing_sequence_create: {
    description: "Prepare a marketing sequence as a draft. A sequence defines the entry wait and email steps; nothing is activated or sent. Apply only after explicit confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_create.input }),
  },
  crm_prepare_marketing_sequence_update: {
    description: "Prepare changes to a non-active marketing sequence, including steps and send rules. Apply only after explicit confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_update.input }),
  },
  crm_prepare_marketing_sequence_activate: {
    description: "Prepare activation of a marketing sequence after validating account, templates, timezone and unsubscribe links. Apply only after explicit confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_activate.input }),
  },
  crm_prepare_marketing_sequence_pause: {
    description: "Prepare pausing an active marketing sequence. Scheduled deliveries remain pending. Apply only after explicit confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_pause.input }),
  },
  crm_prepare_marketing_sequence_archive: {
    description: "Prepare archival of a marketing sequence, cancelling pending deliveries. Apply only after explicit confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_sequence_archive.input }),
  },
  crm_prepare_marketing_enrollment_create: {
    description: "Prepare enrollment of an authorized lead in a marketing sequence. The wait starts at the entry date; nothing is sent immediately. Apply only after explicit confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_enrollment_create.input }),
  },
  crm_prepare_marketing_enrollment_cancel: {
    description: "Prepare cancellation of one marketing enrollment and its pending deliveries. Apply only after explicit confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_marketing_enrollment_cancel.input }),
  },
  crm_prepare_email_campaign_create: {
    description: "Prepare an email marketing campaign as a draft. Use this dedicated tool. It never schedules, tests or sends email.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_campaign_draft.input }),
  },
  crm_prepare_email_campaign_update: {
    description: "Prepare an update to a draft email marketing campaign. It never schedules, tests or sends email.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_campaign_update.input }),
  },
  crm_prepare_email_campaign_cancel: {
    description: "Prepare cancellation of an email marketing campaign, including pending deliveries. Apply only after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_email_campaign_cancel.input }),
  },
  crm_prepare_sms_campaign_create: {
    description: "Prepare an SMS marketing campaign as a draft. Use this dedicated tool. It never schedules, tests or sends SMS.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_sms_campaign_draft.input }),
  },
  crm_prepare_sms_campaign_update: {
    description: "Prepare an update to a draft SMS marketing campaign. It never schedules, tests or sends SMS.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_sms_campaign_update.input }),
  },
  crm_prepare_sms_campaign_cancel: {
    description: "Prepare cancellation of an SMS marketing campaign, including pending deliveries. Apply only after explicit user confirmation.",
    input: z.strictObject({ idempotencyKey: uuid, input: assistantCommands.crm_prepare_sms_campaign_cancel.input }),
  },
  crm_get_confirmed_action: {
    description: "Get the current preview, version and outcome of a previously prepared CRM action.",
    input: z.strictObject({ actionId: uuid }),
  },
  crm_apply_confirmed_action: {
    description: "Apply an exact prepared CRM action only after the user explicitly confirms the displayed preview. confirmation must be true and version must match the preview.",
    input: z.strictObject({ actionId: uuid, version: z.int().positive(), confirmation: z.literal(true) }),
  },
  crm_discard_confirmed_action: {
    description: "Discard a pending prepared CRM action that the user does not want applied.",
    input: z.strictObject({ actionId: uuid, version: z.int().positive() }),
  },
  crm_prepare_confirmed_action_batch: {
    description: "Prepare up to 50 CRM actions from a reviewed report. Every item remains pending until separately selected and applied. Evidence references must point to persisted Quo messages, never copied conversation text.",
    input: z.strictObject({ actions: z.array(confirmedBatchItem).min(1).max(50).refine((items) => new Set(items.map((item) => item.idempotencyKey)).size === items.length, "duplicate_idempotency_key") }),
  },
  crm_apply_confirmed_action_batch: {
    description: "Apply selected prepared CRM actions only after the user explicitly confirms the displayed batch preview. Each action returns its own receipt or error.",
    input: z.strictObject({ actions: z.array(z.strictObject({ actionId: uuid, version: z.int().positive() })).min(1).max(50).refine((items) => new Set(items.map((item) => item.actionId)).size === items.length, "duplicate_action_id"), confirmation: z.literal(true) }),
  },
} as const;
export type AssistantMcpConfirmedActionName = keyof typeof assistantMcpConfirmedActions;
export const assistantMcpConfirmedActionNames = Object.keys(assistantMcpConfirmedActions) as AssistantMcpConfirmedActionName[];
export function isAssistantMcpConfirmedActionName(name: string): name is AssistantMcpConfirmedActionName { return Object.hasOwn(assistantMcpConfirmedActions, name); }
export function assistantMcpConfirmedActionInput(name: AssistantMcpConfirmedActionName) { return assistantMcpConfirmedActions[name].input; }
export function assistantMcpConfirmedActionScopes(name: AssistantMcpConfirmedActionName): AssistantScope[] {
  if (["crm_prepare_confirmed_action_batch", "crm_apply_confirmed_action_batch"].includes(name)) return ["crm.actions.write", "crm.communications.read"];
  if (name.startsWith("crm_prepare_marketing_")) {
    const command = assistantMcpConfirmedPrepareCommands[name];
    if (command) return requiredAssistantCommandScopes(command);
  }
  return ["crm.actions.write"];
}
/** Dedicated prepare tools map to the persisted confirmed-action lifecycle instead of the generic union tool. */
export const assistantMcpConfirmedPrepareCommands: Partial<Record<AssistantMcpConfirmedActionName, AssistantCommandName>> = {
  crm_prepare_contact_create: "crm_prepare_contact_create",
  crm_prepare_lead_create: "crm_prepare_lead_create",
  crm_prepare_lead_note: "crm_prepare_lead_note",
  crm_prepare_lead_update: "crm_prepare_lead_update",
  crm_prepare_activity_create: "crm_prepare_activity_create",
  crm_prepare_activity_update: "crm_prepare_activity_update",
  crm_prepare_activity_complete: "crm_prepare_activity_complete",
  crm_prepare_automation_create: "crm_prepare_automation_draft",
  crm_prepare_automation_update: "crm_prepare_automation_update",
  crm_prepare_automation_activate: "crm_prepare_automation_activate",
  crm_prepare_automation_pause: "crm_prepare_automation_pause",
  crm_prepare_automation_archive: "crm_prepare_automation_archive",
  crm_prepare_email_template_create: "crm_prepare_email_template_create",
  crm_prepare_email_template_update: "crm_prepare_email_template_update",
  crm_prepare_email_template_archive: "crm_prepare_email_template_archive",
  crm_prepare_marketing_sequence_create: "crm_prepare_marketing_sequence_create",
  crm_prepare_marketing_sequence_update: "crm_prepare_marketing_sequence_update",
  crm_prepare_marketing_sequence_activate: "crm_prepare_marketing_sequence_activate",
  crm_prepare_marketing_sequence_pause: "crm_prepare_marketing_sequence_pause",
  crm_prepare_marketing_sequence_archive: "crm_prepare_marketing_sequence_archive",
  crm_prepare_marketing_enrollment_create: "crm_prepare_marketing_enrollment_create",
  crm_prepare_marketing_enrollment_cancel: "crm_prepare_marketing_enrollment_cancel",
  crm_prepare_email_campaign_create: "crm_prepare_email_campaign_draft",
  crm_prepare_email_campaign_update: "crm_prepare_email_campaign_update",
  crm_prepare_email_campaign_cancel: "crm_prepare_email_campaign_cancel",
  crm_prepare_sms_campaign_create: "crm_prepare_sms_campaign_draft",
  crm_prepare_sms_campaign_update: "crm_prepare_sms_campaign_update",
  crm_prepare_sms_campaign_cancel: "crm_prepare_sms_campaign_cancel",
};
export type AssistantMcpCommandName = AssistantMcpWriteName | AssistantMcpConfirmedActionName;
export function assistantMcpCommandScopes(name: AssistantMcpCommandName): AssistantScope[] {
  return isAssistantMcpWriteName(name) ? assistantMcpWriteScopes(name) : assistantMcpConfirmedActionScopes(name);
}
