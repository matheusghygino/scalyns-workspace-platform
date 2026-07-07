import { z } from "zod";

export const activityTypeSchema = z.enum(["task", "call", "meeting", "email_followup", "note", "visit"]);
export const activityStatusSchema = z.enum(["pending", "completed", "canceled", "archived"]);
export const activityPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);

const uuidOptional = z.string().uuid().optional().nullable().transform((value) => value || undefined);
const dateOptional = z.string().datetime().optional().nullable().transform((value) => value || undefined);

const activityBaseSchema = z.object({
  contactId: uuidOptional,
  description: z.string().max(5000).optional().nullable(),
  dueAt: dateOptional,
  leadId: uuidOptional,
  organizationId: uuidOptional,
  ownerMembershipId: uuidOptional,
  priority: activityPrioritySchema.default("medium"),
  tags: z.array(z.object({ color: z.string().default("#64748b"), name: z.string().min(1).max(80) })).default([]),
  title: z.string().min(1).max(255),
  type: activityTypeSchema.default("task"),
});

export const createActivitySchema = activityBaseSchema.superRefine((value, ctx) => {
  if (["task", "call", "meeting"].includes(value.type) && !value.dueAt) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "due_at_required_for_activity_type", path: ["dueAt"] });
});

export const updateActivitySchema = activityBaseSchema.partial().extend({ status: activityStatusSchema.optional() }).superRefine((value, ctx) => {
  if (value.type && ["task", "call", "meeting"].includes(value.type) && value.dueAt === undefined) return;
  if (value.type && ["task", "call", "meeting"].includes(value.type) && !value.dueAt) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "due_at_required_for_activity_type", path: ["dueAt"] });
});

export const listActivitiesQuerySchema = z.object({
  contactId: z.string().uuid().optional(),
  dueFrom: z.string().datetime().optional(),
  dueTo: z.string().datetime().optional(),
  leadId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  organizationId: z.string().uuid().optional(),
  overdue: z.enum(["true", "false"]).optional(),
  ownerMembershipId: z.string().uuid().optional(),
  priority: activityPrioritySchema.optional(),
  search: z.string().optional(),
  status: activityStatusSchema.optional(),
  type: activityTypeSchema.optional(),
});

export const calendarActivitiesQuerySchema = listActivitiesQuerySchema.extend({
  end: z.string().datetime(),
  start: z.string().datetime(),
});

export const createActivityTagSchema = z.object({ color: z.string().default("#64748b"), name: z.string().min(1).max(80) });

export const createActivityTypeSchema = z.object({ color: z.string().optional(), icon: z.string().optional(), key: z.string().min(1).max(80).regex(/^[a-z0-9_]+$/), label: z.string().min(1).max(120) });
export const updateActivityTypeSchema = createActivityTypeSchema.partial();
