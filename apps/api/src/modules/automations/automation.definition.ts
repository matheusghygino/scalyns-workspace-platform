import { z } from "zod";

export const automationTriggerTypes = ["lead.created", "lead.moved", "lead.stage_dwell", "lead.status_changed", "lead.field_changed", "activity.completed", "communication.inbound", "schedule.daily", "manual"] as const;
export type AutomationTriggerType = (typeof automationTriggerTypes)[number];

export const automationActionStepTypes = ["update_lead", "move_stage", "create_activity", "create_note", "send_email", "send_sms", "notify_slack", "http_request", "run_ai_analysis", "enroll_in_sequence", "cancel_sequence_enrollment", "stop"] as const;
export const automationStepTypes = [...automationActionStepTypes, "wait", "branch"] as const;
export type AutomationActionStepType = (typeof automationActionStepTypes)[number];
export type AutomationStepType = (typeof automationStepTypes)[number];

const id = z.string().uuid();
const triggerSchema = z.object({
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
}).strict();

export const conditionOperators = ["equals", "not_equals", "contains", "not_contains", "exists", "not_exists", "gt", "gte", "lt", "lte", "in", "not_in"] as const;
const scalar = z.union([z.string().max(500), z.number().finite(), z.boolean()]);
const conditionRuleSchema = z.object({
  field: z.string().max(120).regex(/^(lead|contact|organization|activity|event)\.[A-Za-z0-9_.]+$/),
  operator: z.enum(conditionOperators),
  value: z.union([scalar, z.array(scalar).max(50)]).optional(),
}).strict();
const conditionGroupSchema = z.object({
  match: z.enum(["all", "any"]).default("all"),
  rules: z.array(conditionRuleSchema).max(20).default([]),
}).strict();

const actionStepBase = { id: z.string().min(1).max(80), type: z.enum(automationActionStepTypes) };
const actionStepSchema = z.discriminatedUnion("type", [
  z.object({ ...actionStepBase, type: z.literal("update_lead"), config: z.object({
    customFields: z.record(z.string().max(120), z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()])).default({}),
    addTags: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    removeTags: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    ownerMembershipId: id.optional(),
    description: z.string().max(5000).optional(),
    source: z.string().max(120).optional(),
  }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("move_stage"), config: z.object({ pipelineId: id.optional(), stageId: id }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("create_activity"), config: z.object({
    title: z.string().trim().min(1).max(255),
    activityType: z.enum(["task", "call", "meeting", "email_followup", "note", "visit"]).default("task"),
    dueInMinutes: z.number().int().min(0).max(525_600).default(1440),
    priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
    description: z.string().max(5000).optional(),
    assignToOwner: z.boolean().default(true),
  }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("create_note"), config: z.object({ body: z.string().trim().min(1).max(5000) }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("send_email"), config: z.object({
    accountId: id,
    templateId: id.optional(),
    subject: z.string().max(255).optional(),
    textBody: z.string().max(20_000).optional(),
  }).strict().refine((value) => value.templateId || (value.subject && value.textBody), "email_template_or_content_required") }).strict(),
  z.object({ ...actionStepBase, type: z.literal("send_sms"), config: z.object({ channelId: id, content: z.string().trim().min(1).max(1600) }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("notify_slack"), config: z.object({
    connectionId: id.optional(),
    channelId: z.string().min(1).max(80),
    text: z.string().trim().min(1).max(3000),
  }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("http_request"), config: z.object({
    url: z.string().url().max(2000),
    method: z.enum(["POST", "PUT", "PATCH", "GET"]).default("POST"),
    body: z.string().max(20_000).optional(),
    secret: z.string().max(240).optional(),
  }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("run_ai_analysis"), config: z.object({ ruleId: id }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("enroll_in_sequence"), config: z.object({ sequenceId: id }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("cancel_sequence_enrollment"), config: z.object({ sequenceId: id }).strict() }).strict(),
  z.object({ ...actionStepBase, type: z.literal("stop"), config: z.object({}).strict().default({}) }).strict(),
]);
const waitStepSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal("wait"),
  config: z.object({ minutes: z.number().int().min(1).max(43_200), reason: z.string().max(500).optional() }).strict(),
}).strict();
const branchStepSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal("branch"),
  config: z.object({
    conditions: conditionGroupSchema,
    then: z.array(actionStepSchema).max(20),
    else: z.array(actionStepSchema).max(20),
  }).strict(),
}).strict();
const stepSchema = z.union([actionStepSchema, waitStepSchema, branchStepSchema]);

export const automationDefinitionSchema = z.object({
  version: z.literal(2),
  trigger: triggerSchema,
  conditions: conditionGroupSchema.optional(),
  limits: z.object({ dailyRuns: z.number().int().min(1).max(5000).default(200) }).strict().optional(),
  steps: z.array(stepSchema).min(1).max(40),
}).strict().superRefine((value, ctx) => {
  if (value.trigger.type === "lead.stage_dwell") {
    if (!value.trigger.pipelineId) ctx.addIssue({ code: "custom", message: "stage_dwell_pipeline_required", path: ["trigger", "pipelineId"] });
    if (!value.trigger.stageId) ctx.addIssue({ code: "custom", message: "stage_dwell_stage_required", path: ["trigger", "stageId"] });
    if (value.trigger.days === undefined) ctx.addIssue({ code: "custom", message: "stage_dwell_days_required", path: ["trigger", "days"] });
  }
  const ids = new Set<string>();
  const visit = (steps: Array<{ id: string; type: string; config: Record<string, unknown> }>) => {
    for (const step of steps) {
      if (ids.has(step.id)) ctx.addIssue({ code: "custom", message: "duplicate_step_id", path: ["steps"] });
      ids.add(step.id);
      if (step.type === "branch") {
        const branch = step.config as { then?: Array<{ id: string; type: string; config: Record<string, unknown> }>; else?: Array<{ id: string; type: string; config: Record<string, unknown> }> };
        visit([...(branch.then ?? []), ...(branch.else ?? [])]);
      }
    }
  };
  visit(value.steps as unknown as Array<{ id: string; type: string; config: Record<string, unknown> }>);
});
export type AutomationDefinition = z.infer<typeof automationDefinitionSchema>;
export type AutomationStep = AutomationDefinition["steps"][number];
export type AutomationActionStep = z.infer<typeof actionStepSchema>;
export type AutomationConditionGroup = z.infer<typeof conditionGroupSchema>;

export function definitionFromLegacy(flow: {
  actions: Array<Record<string, unknown>>;
  triggerConfig: Record<string, unknown>;
  triggerType: string;
}): AutomationDefinition | null {
  const stored = flow.triggerConfig.definition;
  const parsed = automationDefinitionSchema.safeParse(stored);
  if (parsed.success) return parsed.data;
  if (flow.triggerType !== "lead.moved") return null;
  const graph = flow.triggerConfig.graph as { nodes?: Array<{ config?: Record<string, unknown>; id?: string; kind?: string; type?: string }>; edges?: Array<{ from?: string; to?: string }> } | undefined;
  const trigger = graph?.nodes?.find((node) => node.kind === "trigger" && node.type === "lead.moved");
  if (!trigger?.id) return null;
  const nodes = graph?.nodes ?? []; const edges = graph?.edges ?? [];
  const visited = new Set<string>(); const queue = [trigger.id]; const steps: AutomationStep[] = [];
  while (queue.length) {
    const nodeId = queue.shift()!;
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);
    const node = nodes.find((item) => item.id === nodeId);
    if (node?.kind === "action" && node.type && node.type !== "stop") {
      const config = node.config ?? {};
      const stepId = `legacy-${steps.length + 1}`;
      if (node.type === "move_lead" && typeof config.stageId === "string") steps.push({ id: stepId, type: "move_stage", config: { stageId: config.stageId } });
      if (node.type === "send_email" && typeof config.accountId === "string") steps.push({ id: stepId, type: "send_email", config: { accountId: config.accountId, ...(typeof config.templateId === "string" ? { templateId: config.templateId } : {}), ...(typeof config.subject === "string" ? { subject: config.subject } : {}), ...(typeof config.textBody === "string" ? { textBody: config.textBody } : {}) } });
    }
    for (const edge of edges.filter((item) => item.from === nodeId)) if (edge.to) queue.push(edge.to);
  }
  const config = trigger.config ?? {};
  const definition = {
    version: 2 as const,
    trigger: { type: "lead.moved" as const, ...(typeof config.pipelineId === "string" ? { pipelineId: config.pipelineId } : {}), ...(typeof config.toStageId === "string" ? { stageId: config.toStageId } : {}), ...(typeof config.fromStageId === "string" ? { fromStageId: config.fromStageId } : {}) },
    steps,
  };
  const validated = automationDefinitionSchema.safeParse(definition);
  return validated.success ? validated.data : null;
}

export function triggerMatches(trigger: AutomationDefinition["trigger"], event: { type: string; payload: Record<string, unknown> }): boolean {
  if (trigger.type !== event.type) return false;
  const payload = event.payload;
  const text = (key: string) => typeof payload[key] === "string" ? payload[key] as string : undefined;
  if (trigger.pipelineId && text("pipelineId") !== trigger.pipelineId) return false;
  if (trigger.stageId && text("toStageId") !== trigger.stageId && text("stageId") !== trigger.stageId) return false;
  if (trigger.fromStageId && text("fromStageId") !== trigger.fromStageId) return false;
  if (trigger.status && text("status") !== trigger.status) return false;
  if (trigger.activityType && text("activityType") !== trigger.activityType) return false;
  if (trigger.channelId && text("channelId") !== trigger.channelId) return false;
  return true;
}

export function readWorkflowField(context: Record<string, unknown>, path: string): unknown {
  const segments = path.split(".");
  if (segments[0] !== "lead" && segments[0] !== "contact" && segments[0] !== "organization" && segments[0] !== "activity" && segments[0] !== "event") return undefined;
  let value: unknown = context[segments[0]];
  for (const segment of segments.slice(1)) {
    if (["__proto__", "constructor", "prototype"].includes(segment)) return undefined;
    if (value === null || typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

export function evaluateConditions(conditions: AutomationConditionGroup | undefined, context: Record<string, unknown>): boolean {
  if (!conditions || conditions.rules.length === 0) return true;
  const results = conditions.rules.map((rule) => compare(readWorkflowField(context, rule.field), rule.operator, rule.value));
  return conditions.match === "all" ? results.every(Boolean) : results.some(Boolean);
}

function compare(actual: unknown, operator: string, expected: unknown): boolean {
  const list = (value: unknown) => Array.isArray(value) ? value : [value];
  if (operator === "exists") return actual !== undefined && actual !== null && actual !== "";
  if (operator === "not_exists") return actual === undefined || actual === null || actual === "";
  if (operator === "equals") return String(actual ?? "") === String(expected ?? "");
  if (operator === "not_equals") return String(actual ?? "") !== String(expected ?? "");
  if (operator === "contains") return Array.isArray(actual) ? actual.some((item) => String(item).toLowerCase().includes(String(expected ?? "").toLowerCase())) : String(actual ?? "").toLowerCase().includes(String(expected ?? "").toLowerCase());
  if (operator === "not_contains") return !compare(actual, "contains", expected);
  if (operator === "in") return list(expected).some((item) => String(item) === String(actual ?? ""));
  if (operator === "not_in") return !compare(actual, "in", expected);
  const left = Number(actual); const right = Number(expected);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
  if (operator === "gt") return left > right;
  if (operator === "gte") return left >= right;
  if (operator === "lt") return left < right;
  if (operator === "lte") return left <= right;
  return false;
}

export function renderWorkflowText(template: string, context: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g, (_match, path: string) => {
    const value = readWorkflowField(context, path);
    if (value === undefined || value === null) return "";
    if (typeof value === "object") return Array.isArray(value) ? value.join(", ") : JSON.stringify(value);
    return String(value);
  });
}


