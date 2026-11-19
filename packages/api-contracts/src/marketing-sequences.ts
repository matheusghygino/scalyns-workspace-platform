import * as z from "zod/v4";

export const marketingSequenceStatuses = ["draft", "active", "paused", "archived"] as const;
export const marketingEnrollmentStates = ["active", "completed", "cancelled", "suppressed"] as const;
export const marketingDeliveryStatuses = ["scheduled", "reserved", "sending", "sent", "delivered", "bounced", "failed", "cancelled", "skipped", "unknown"] as const;
export const marketingSuppressionChannels = ["email", "sms", "all"] as const;
export const marketingSuppressionReasons = ["opt_out", "dnc", "invalid", "bounced", "complained", "manual"] as const;

const id = z.uuid();
const timezone = z.string().max(100).refine((value) => {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}, "invalid_timezone");

export const marketingSequenceStepInput = z.strictObject({
  stepNo: z.int().min(1).max(20),
  dayOffset: z.int().min(0).max(365),
  templateId: id,
  utmCampaign: z.string().max(120).optional(),
  utmContent: z.string().max(120).optional(),
  enabled: z.boolean().default(true),
});

export const marketingSequenceCreateInput = z.strictObject({
  name: z.string().trim().min(1).max(255),
  description: z.string().max(2000).optional(),
  emailAccountId: id,
  timezone,
  sendHour: z.int().min(0).max(23).default(9),
  sendMinute: z.int().min(0).max(59).default(0),
  eligibilityPipelineId: id,
  eligibilityStageId: id,
  entryWaitDays: z.int().min(0).max(365).default(60),
  rampUpDays: z.int().min(0).max(365).default(7),
  initialDailyLimit: z.int().min(1).max(5000).default(20),
  dailyLimit: z.int().min(1).max(5000).default(50),
  landingUrl: z.string().url().max(2000).optional(),
  steps: z.array(marketingSequenceStepInput).min(1).max(20),
}).superRefine((value, ctx) => {
  if (value.dailyLimit < value.initialDailyLimit) ctx.addIssue({ code: "custom", message: "daily_limit_must_not_be_lower_than_initial", path: ["dailyLimit"] });
  const numbers = new Set(value.steps.map((step) => step.stepNo));
  if (numbers.size !== value.steps.length) ctx.addIssue({ code: "custom", message: "duplicate_step_number", path: ["steps"] });
});

export const marketingSequenceUpdateInput = z.strictObject({
  sequenceId: id,
  name: z.string().trim().min(1).max(255).optional(),
  description: z.string().max(2000).optional(),
  emailAccountId: id.optional(),
  timezone: timezone.optional(),
  sendHour: z.int().min(0).max(23).optional(),
  sendMinute: z.int().min(0).max(59).optional(),
  eligibilityPipelineId: id.optional(),
  eligibilityStageId: id.optional(),
  entryWaitDays: z.int().min(0).max(365).optional(),
  rampUpDays: z.int().min(0).max(365).optional(),
  initialDailyLimit: z.int().min(1).max(5000).optional(),
  dailyLimit: z.int().min(1).max(5000).optional(),
  landingUrl: z.string().url().max(2000).nullable().optional(),
  steps: z.array(marketingSequenceStepInput).min(1).max(20).optional(),
  expectedVersion: z.int().positive().optional(),
}).refine((value) => Object.keys(value).some((key) => !["sequenceId", "expectedVersion"].includes(key)), "at_least_one_field");

export const marketingSequenceTarget = z.strictObject({ sequenceId: id, expectedVersion: z.int().positive().optional() });
export const marketingEnrollmentCreateInput = z.strictObject({
  sequenceId: id,
  leadId: id,
  enteredAt: z.iso.datetime({ offset: true }).optional(),
  idempotencyKey: z.uuid().optional(),
});
export const marketingEnrollmentCancelInput = z.strictObject({ enrollmentId: id, reason: z.string().max(500).optional() });
export const marketingSequencePreviewInput = z.strictObject({ sequenceId: id, limit: z.int().min(1).max(100).default(25) });
export const marketingSequenceListInput = z.strictObject({ status: z.enum(marketingSequenceStatuses).optional(), limit: z.int().min(1).max(100).default(50) });
export const marketingSequenceGetInput = z.strictObject({ sequenceId: id });
export const marketingSequenceMetricsInput = z.strictObject({ sequenceId: id });
export const marketingSuppressionCreateInput = z.strictObject({ channel: z.enum(marketingSuppressionChannels).default("email"), address: z.string().trim().min(3).max(320), reason: z.enum(marketingSuppressionReasons).default("manual"), source: z.string().max(120).optional() });
export const marketingSuppressionDeleteInput = z.strictObject({ id: id });
export const marketingSendBudgetQuery = z.strictObject({ channel: z.enum(["email", "sms"]).default("email"), day: z.iso.date().optional(), timezone: z.string().max(100).optional() });

export type MarketingSequenceCreateInput = z.infer<typeof marketingSequenceCreateInput>;
export type MarketingSequenceUpdateInput = z.infer<typeof marketingSequenceUpdateInput>;
export type MarketingEnrollmentCreateInput = z.infer<typeof marketingEnrollmentCreateInput>;
