import { z } from "zod";

import { isValidTimezone } from "./marketing-sequence.time.js";

const uuid = z.string().uuid();
const timezone = z.string().max(100).refine(isValidTimezone, "invalid_timezone");
const step = z.object({
  stepNo: z.number().int().min(1).max(20),
  dayOffset: z.number().int().min(0).max(365),
  templateId: uuid,
  utmCampaign: z.string().max(120).optional(),
  utmContent: z.string().max(120).optional(),
  enabled: z.boolean().default(true),
}).strict();

export const createSequenceSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string().max(2000).optional(),
  emailAccountId: uuid,
  timezone,
  sendHour: z.number().int().min(0).max(23).default(9),
  sendMinute: z.number().int().min(0).max(59).default(0),
  eligibilityPipelineId: uuid,
  eligibilityStageId: uuid,
  entryWaitDays: z.number().int().min(0).max(365).default(60),
  rampUpDays: z.number().int().min(0).max(365).default(7),
  initialDailyLimit: z.number().int().min(1).max(5000).default(20),
  dailyLimit: z.number().int().min(1).max(5000).default(50),
  landingUrl: z.string().url().max(2000).optional(),
  steps: z.array(step).min(1).max(20),
}).strict().superRefine((value, ctx) => {
  if (value.dailyLimit < value.initialDailyLimit) ctx.addIssue({ code: "custom", message: "daily_limit_must_not_be_lower_than_initial", path: ["dailyLimit"] });
  if (new Set(value.steps.map((entry) => entry.stepNo)).size !== value.steps.length) ctx.addIssue({ code: "custom", message: "duplicate_step_number", path: ["steps"] });
});

export const updateSequenceSchema = z.object({
  sequenceId: uuid,
  name: z.string().trim().min(1).max(255).optional(),
  description: z.string().max(2000).optional(),
  emailAccountId: uuid.optional(),
  timezone: timezone.optional(),
  sendHour: z.number().int().min(0).max(23).optional(),
  sendMinute: z.number().int().min(0).max(59).optional(),
  eligibilityPipelineId: uuid.optional(),
  eligibilityStageId: uuid.optional(),
  entryWaitDays: z.number().int().min(0).max(365).optional(),
  rampUpDays: z.number().int().min(0).max(365).optional(),
  initialDailyLimit: z.number().int().min(1).max(5000).optional(),
  dailyLimit: z.number().int().min(1).max(5000).optional(),
  landingUrl: z.string().url().max(2000).nullable().optional(),
  steps: z.array(step).min(1).max(20).optional(),
  expectedVersion: z.number().int().positive().optional(),
}).strict().refine((value) => Object.keys(value).some((key) => key !== "expectedVersion"), "at_least_one_field");

export const sequenceTargetSchema = z.object({ sequenceId: uuid, expectedVersion: z.number().int().positive().optional() }).strict();
export const sequenceListQuerySchema = z.object({
  status: z.enum(["draft", "active", "paused", "archived"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();
export const enrollmentCreateSchema = z.object({
  sequenceId: uuid,
  leadId: uuid,
  enteredAt: z.string().datetime({ offset: true }).optional(),
  idempotencyKey: z.string().uuid().optional(),
}).strict();
export const enrollmentCancelSchema = z.object({ enrollmentId: uuid, reason: z.string().max(500).optional() }).strict();
export const sequencePreviewSchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25) }).strict();
export const suppressionCreateSchema = z.object({
  channel: z.enum(["email", "sms", "all"]).default("email"),
  address: z.string().trim().min(3).max(320),
  reason: z.enum(["opt_out", "dnc", "invalid", "bounced", "complained", "manual"]).default("manual"),
  source: z.string().max(120).optional(),
}).strict();
export const budgetQuerySchema = z.object({
  channel: z.enum(["email", "sms"]).default("email"),
  day: z.string().date().optional(),
  timezone: z.string().max(100).optional(),
}).strict();
export const deliveryListQuerySchema = z.object({
  status: z.enum(["scheduled", "reserved", "sending", "sent", "delivered", "bounced", "failed", "cancelled", "skipped", "unknown"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
}).strict();
export const enrollmentImportSchema = z.object({
  leadIds: z.array(uuid).min(1).max(100),
  enteredAt: z.string().datetime({ offset: true }).optional(),
  dryRun: z.boolean().default(true),
}).strict();

export const fromStageBulkSchema = z.object({
  dryRun: z.boolean().default(true),
  limit: z.number().int().min(1).max(200).default(200),
  sourcePipelineId: uuid,
  sourceStageId: uuid,
  targetPipelineId: uuid,
  targetStageId: uuid,
}).strict();
