import * as z from "zod/v4";

export const automationTriggerTypes = [
  "lead.created",
  "lead.moved",
  "lead.stage_dwell",
  "lead.status_changed",
  "lead.field_changed",
  "activity.completed",
  "communication.inbound",
  "schedule.daily",
  "manual",
] as const;

export const automationActionStepTypes = [
  "update_lead",
  "move_stage",
  "create_activity",
  "create_note",
  "send_email",
  "send_sms",
  "notify_slack",
  "http_request",
  "run_ai_analysis",
  "enroll_in_sequence",
  "cancel_sequence_enrollment",
  "stop",
] as const;

export const automationStepTypes = [...automationActionStepTypes, "wait", "branch"] as const;

const id = z.uuid();
const uuid = z.uuid();
const scalar = z.union([z.string().max(500), z.number().finite(), z.boolean()]);

export const automationConditionGroupInput = z.strictObject({
  match: z.enum(["all", "any"]).default("all"),
  rules: z.array(z.strictObject({
    field: z.string().max(120).regex(/^(lead|contact|organization|activity|event)\.[A-Za-z0-9_.]+$/),
    operator: z.enum(["equals", "not_equals", "contains", "not_contains", "exists", "not_exists", "gt", "gte", "lt", "lte", "in", "not_in"]),
    value: z.union([scalar, z.array(scalar).max(50)]).optional(),
  })).max(20).default([]),
});

export const automationTriggerInput = z.strictObject({
  type: z.enum(automationTriggerTypes),
  pipelineId: id.optional(),
  stageId: id.optional(),
  fromStageId: id.optional(),
  days: z.number().int().min(0).max(3650).optional(),
  status: z.enum(["won", "lost"]).optional(),
  activityType: z.string().max(60).optional(),
  channelId: id.optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  timezone: z.string().max(100).optional(),
});

const actionBase = { id: z.string().min(1).max(80) };

export const automationActionStepInput = z.discriminatedUnion("type", [
  z.strictObject({ ...actionBase, type: z.literal("update_lead"), config: z.strictObject({
    customFields: z.record(z.string().max(120), z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()])).default({}),
    addTags: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    removeTags: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    ownerMembershipId: id.optional(),
    description: z.string().max(5000).optional(),
    source: z.string().max(120).optional(),
  }) }),
  z.strictObject({ ...actionBase, type: z.literal("move_stage"), config: z.strictObject({ pipelineId: id.optional(), stageId: id }) }),
  z.strictObject({ ...actionBase, type: z.literal("create_activity"), config: z.strictObject({
    title: z.string().trim().min(1).max(255),
    activityType: z.enum(["task", "call", "meeting", "email_followup", "note", "visit"]).default("task"),
    dueInMinutes: z.number().int().min(0).max(525_600).default(1440),
    priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
    description: z.string().max(5000).optional(),
    assignToOwner: z.boolean().default(true),
  }) }),
  z.strictObject({ ...actionBase, type: z.literal("create_note"), config: z.strictObject({ body: z.string().trim().min(1).max(5000) }) }),
  z.strictObject({ ...actionBase, type: z.literal("send_email"), config: z.strictObject({
    accountId: id,
    templateId: id.optional(),
    subject: z.string().max(255).optional(),
    textBody: z.string().max(20_000).optional(),
  }).refine((value) => Boolean(value.templateId || (value.subject && value.textBody)), "email_template_or_content_required") }),
  z.strictObject({ ...actionBase, type: z.literal("send_sms"), config: z.strictObject({ channelId: id, content: z.string().trim().min(1).max(1600) }) }),
  z.strictObject({ ...actionBase, type: z.literal("notify_slack"), config: z.strictObject({
    connectionId: id.optional(),
    channelId: z.string().min(1).max(80),
    text: z.string().trim().min(1).max(3000),
  }) }),
  z.strictObject({ ...actionBase, type: z.literal("http_request"), config: z.strictObject({
    url: z.string().url().max(2000),
    method: z.enum(["POST", "PUT", "PATCH", "GET"]).default("POST"),
    body: z.string().max(20_000).optional(),
    secret: z.string().max(240).optional(),
  }) }),
  z.strictObject({ ...actionBase, type: z.literal("run_ai_analysis"), config: z.strictObject({ ruleId: id }) }),
  z.strictObject({ ...actionBase, type: z.literal("enroll_in_sequence"), config: z.strictObject({ sequenceId: id }) }),
  z.strictObject({ ...actionBase, type: z.literal("cancel_sequence_enrollment"), config: z.strictObject({ sequenceId: id }) }),
  z.strictObject({ ...actionBase, type: z.literal("stop"), config: z.strictObject({}).default({}) }),
]);

export const automationWaitStepInput = z.strictObject({
  ...actionBase,
  type: z.literal("wait"),
  config: z.strictObject({ minutes: z.number().int().min(1).max(43_200), reason: z.string().max(500).optional() }),
});

export const automationBranchStepInput = z.strictObject({
  ...actionBase,
  type: z.literal("branch"),
  config: z.strictObject({
    conditions: automationConditionGroupInput,
    then: z.array(automationActionStepInput).max(20),
    else: z.array(automationActionStepInput).max(20),
  }),
});

export const automationStepInput = z.union([automationActionStepInput, automationWaitStepInput, automationBranchStepInput]);

export const automationDefinitionInput = z.strictObject({
  version: z.literal(2),
  trigger: automationTriggerInput,
  conditions: automationConditionGroupInput.optional(),
  limits: z.strictObject({ dailyRuns: z.number().int().min(1).max(5000).default(200) }).optional(),
  steps: z.array(automationStepInput).min(1).max(40),
});

export type AutomationDefinitionInput = z.infer<typeof automationDefinitionInput>;
export type AutomationActionStepInput = z.infer<typeof automationActionStepInput>;
export type AutomationTriggerInput = z.infer<typeof automationTriggerInput>;

export const emailTemplateCreateInput = z.strictObject({
  name: z.string().trim().min(1).max(255),
  subject: z.string().trim().min(1).max(500),
  htmlBody: z.string().max(200_000).optional(),
  textBody: z.string().max(200_000).optional(),
  designJson: z.record(z.string(), z.unknown()).optional(),
  editorType: z.enum(["visual", "code", "text"]).default("code"),
  folderName: z.string().max(120).optional(),
  previewText: z.string().max(500).optional(),
  variables: z.array(z.string().max(120)).max(100).default([]),
}).refine((value) => Boolean(value.htmlBody?.trim() || value.textBody?.trim()), "email_template_content_required");

export const emailTemplateUpdateInput = z.strictObject({
  templateId: uuid,
  name: z.string().trim().min(1).max(255).optional(),
  subject: z.string().trim().min(1).max(500).optional(),
  htmlBody: z.string().max(200_000).optional(),
  textBody: z.string().max(200_000).optional(),
  designJson: z.record(z.string(), z.unknown()).optional(),
  editorType: z.enum(["visual", "code", "text"]).optional(),
  folderName: z.string().max(120).optional(),
  previewText: z.string().max(500).optional(),
  variables: z.array(z.string().max(120)).max(100).optional(),
}).refine((value) => Object.keys(value).some((key) => key !== "templateId"), "at_least_one_field");

export const emailTemplateArchiveInput = z.strictObject({ templateId: uuid });
