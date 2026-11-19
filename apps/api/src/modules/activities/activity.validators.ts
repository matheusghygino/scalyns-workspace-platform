import { z } from "zod";
import { isTimezone } from "../calendar/calendar.mapping.js";

export const activityTypeSchema = z.enum(["task", "call", "meeting", "email_followup", "note", "visit"]);
export const activityStatusSchema = z.enum(["pending", "completed", "canceled", "archived"]);
export const activityPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);
const uuidNullable = z.string().uuid().nullable().optional();
const dateNullable = z.string().datetime({ offset: true }).nullable().optional();
const tagSchema = z.object({ color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#64748b"), name: z.string().trim().min(1).max(80) });

const fields = z.object({
  contactId: uuidNullable, description: z.string().max(5000).nullable().optional(), dueAt: dateNullable,
  startAt: dateNullable, endAt: dateNullable,
  timezone: z.string().max(100).refine(isTimezone, "invalid_timezone").default("UTC"),
  allDay: z.boolean().default(false),
  leadId: uuidNullable, organizationId: uuidNullable,
  ownerMembershipId: z.string().uuid().optional(),
  visibility: z.enum(["workspace", "team", "personal"]).default("personal"), teamId: uuidNullable,
  reminderMinutes: z.array(z.number().int().min(0).max(40320)).max(5).default([]),
  reminderChannel: z.enum(["none", "local", "google"]).default("none"), calendarSyncEnabled: z.boolean().default(false),
  priority: activityPrioritySchema.default("medium"), tags: z.array(tagSchema).max(30).default([]),
  title: z.string().trim().min(1).max(255), type: activityTypeSchema.default("task"),
});

export function validateActivitySchedule(value: { startAt?: string | Date | null; endAt?: string | Date | null; allDay?: boolean; calendarSyncEnabled?: boolean; visibility?: string; teamId?: string | null; reminderChannel?: string }, ctx: z.RefinementCtx) {
  if (Boolean(value.startAt) !== Boolean(value.endAt)) ctx.addIssue({ code: "custom", message: "start_and_end_required_together", path: ["endAt"] });
  if (value.startAt && value.endAt && new Date(value.endAt) <= new Date(value.startAt)) ctx.addIssue({ code: "custom", message: "end_must_follow_start", path: ["endAt"] });
  if (value.allDay && [value.startAt, value.endAt].some((date) => date && !new Date(date).toISOString().endsWith("T00:00:00.000Z"))) ctx.addIssue({ code: "custom", message: "all_day_requires_utc_date_anchors", path: ["startAt"] });
  if (value.calendarSyncEnabled && !value.startAt) ctx.addIssue({ code: "custom", message: "calendar_requires_explicit_schedule", path: ["startAt"] });
  if (value.reminderChannel === "google" && !value.calendarSyncEnabled) ctx.addIssue({ code: "custom", message: "google_reminder_requires_calendar_sync", path: ["reminderChannel"] });
  if (value.visibility === "team" && !value.teamId) ctx.addIssue({ code: "custom", message: "team_required", path: ["teamId"] });
  if (value.visibility && value.visibility !== "team" && value.teamId) ctx.addIssue({ code: "custom", message: "team_only_for_team_visibility", path: ["teamId"] });
}

export const createActivitySchema = fields.strict().superRefine(validateActivitySchedule);
// Lifecycle and assignment deliberately have separate routes/permissions. strict() prevents bypass.
export const updateActivitySchema = fields.omit({ ownerMembershipId: true }).partial().extend({ expectedVersion: z.number().int().positive().optional() }).strict();
export const persistedActivityScheduleSchema = fields.pick({ startAt: true, endAt: true, timezone: true, allDay: true, visibility: true, teamId: true, reminderChannel: true, calendarSyncEnabled: true }).superRefine(validateActivitySchedule);
export const assignActivitySchema = z.object({ ownerMembershipId: z.string().uuid(), expectedVersion: z.number().int().positive().optional() }).strict();
export const listActivitiesQuerySchema = z.object({
  contactId: z.string().uuid().optional(), dueFrom: z.string().datetime({ offset: true }).optional(), dueTo: z.string().datetime({ offset: true }).optional(),
  leadId: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(200).default(100), offset: z.coerce.number().int().min(0).default(0),
  organizationId: z.string().uuid().optional(), overdue: z.enum(["true", "false"]).optional(), ownerMembershipId: z.string().uuid().optional(),
  priority: activityPrioritySchema.optional(), search: z.string().max(255).optional(), status: activityStatusSchema.optional(), type: activityTypeSchema.optional(),
});
export const calendarActivitiesQuerySchema = listActivitiesQuerySchema.extend({ end: z.string().datetime({ offset: true }), start: z.string().datetime({ offset: true }) }).refine((value) => new Date(value.end) > new Date(value.start) && new Date(value.end).getTime() - new Date(value.start).getTime() <= 93 * 86400_000, "calendar_range_max_93_days");
export const createActivityTagSchema = tagSchema;
export const createActivityTypeSchema = z.object({ color: z.string().optional(), icon: z.string().optional(), key: z.string().min(1).max(80).regex(/^[a-z0-9_]+$/), label: z.string().min(1).max(120) });
export const updateActivityTypeSchema = createActivityTypeSchema.partial();
