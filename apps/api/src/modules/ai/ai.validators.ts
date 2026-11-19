import { z } from "zod";
import { calendarDayCount, defaultScanWindow, isValidCalendarDate } from "./ai.window.js";

export const aiModel = "gpt-5.4-mini-2026-03-17";
export const groqModel = "openai/gpt-oss-20b";
export const groqModels = [
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
] as const;
export const openRouterModel = "openai/gpt-oss-20b:free";
export const aiPromptVersion = "quo-planner-v2";
export function reportModelFallbacks(provider: string, current: string) {
  if (provider !== "groq") return [current];
  return [...new Set([current, ...groqModels])];
}
export function modelAllowedForProvider(provider: string, model: string) {
  if (provider === "openai") return model === aiModel;
  if (provider === "deepseek") return ["deepseek-chat", "deepseek-reasoner"].includes(model);
  if (provider === "groq") return (groqModels as readonly string[]).includes(model);
  if (provider === "openrouter") return model === openRouterModel;
  return false;
}
export const aiPricingVersion = "openai-public-2026-10-28";
export const aiMaxOutputTokens = 4096;
export const aiBudgetSchema = z
  .object({
    dailyTokenLimit: z.number().int().min(10_000).max(10_000_000),
    dailyRequestLimit: z.number().int().min(1).max(1000),
  })
  .strict();
const calendarDate = z
  .string()
  .refine((value) => isValidCalendarDate(value), "ai_scan_window_invalid");
export const aiScanWindowSchema = z
  .object({
    mode: z.enum(["yesterday_today", "last_days", "custom"]).default("yesterday_today"),
    days: z.number().int().min(1).max(30).default(2),
    from: calendarDate.nullable().default(null),
    to: calendarDate.nullable().default(null),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode !== "custom") return;
    if (!value.from || !value.to) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "ai_scan_window_invalid" });
      return;
    }
    if (value.from > value.to || calendarDayCount(value.from, value.to) > 30)
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "ai_scan_window_invalid" });
  })
  .default(defaultScanWindow);
const fieldKey = z
  .string()
  .max(100)
  .regex(/^(description|custom\.[a-zA-Z][a-zA-Z0-9_]{0,79})$/)
  .refine((key) => !["__proto__", "constructor", "prototype"].includes(key.replace("custom.", "")));
const timezoneSchema = z.string().min(1).max(100).refine((value) => {
  try { new Intl.DateTimeFormat("en", { timeZone: value }).format(); return true; } catch { return false; }
}, "invalid_timezone");
export const aiConfigSchema = z
  .object({
    model: z
      .enum([aiModel, "deepseek-chat", "deepseek-reasoner", ...groqModels, openRouterModel])
      .default(aiModel),
    mode: z.enum(["summary", "review", "automatic"]).default("review"),
    channelIds: z.array(z.string().uuid()).min(1).max(30),
    sources: z
      .array(z.enum(["sms", "calls"]))
      .min(1)
      .max(2),
    callContent: z.enum(["transcript", "summary", "both"]).default("transcript"),
    lookbackDays: z.number().int().min(1).max(30).default(14),
    debounceMinutes: z.number().int().min(1).max(60).default(5),
    instructions: z.string().trim().min(10).max(4000),
    allowedFields: z.array(fieldKey).max(20).default([]),
    allowedContactFields: z.array(fieldKey).max(20).default([]),
    transitions: z
      .array(z.object({ fromStageId: z.string().uuid(), toStageId: z.string().uuid() }).strict())
      .max(30)
      .default([]),
    locale: z.enum(["en", "pt-BR"]).default("pt-BR"),
    reporting: z.object({
      enabled: z.boolean().default(false),
      runAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("07:00"),
      timezone: timezoneSchema.default("America/New_York"),
      channelRoles: z.array(z.object({
        channelId: z.string().uuid(),
        area: z.enum(["sales", "operations", "both"]),
        ownerMembershipId: z.string().uuid().nullable(),
      }).strict()).max(30).default([]),
    }).strict().default({}),
    planner: z.object({
      activities: z.boolean().default(false),
      workRequests: z.boolean().default(false),
      workRequestBoardId: z.string().uuid().nullable().default(null),
      autoCreateActivities: z.boolean().default(false),
      autoApplyConfidence: z.number().min(0.9).max(1).default(0.9),
    }).strict().default({}),
    reconciliation: z
      .object({
        enabled: z.boolean().default(false),
        activatedAt: z.string().datetime({ offset: true }).nullable().default(null),
        runAt: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .default("02:00"),
        timezone: timezoneSchema.default("America/New_York"),
        dailyWindow: z.enum(["previous_day", "yesterday_today"]).default("yesterday_today"),
        window: aiScanWindowSchema,
        createMissingLeads: z.boolean().default(true),
        autoApplyConfidence: z.number().min(0.5).max(1).default(0.9),
        reviewConfidence: z.number().min(0).max(1).default(0.6),
        stageMappings: z
          .array(
            z
              .object({
                outcome: z.enum([
                  "new_lead",
                  "qualified",
                  "quote_sent",
                  "follow_up",
                  "schedule_cleaning",
                  "job_completed",
                  "won",
                  "lost",
                ]),
                stageId: z.string().uuid(),
              })
              .strict(),
          )
          .max(20)
          .default([]),
      })
      .strict()
      .default({}),
  })
  .strict();
export const aiRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    connectionId: z.string().uuid(),
    sourceConnectionId: z.string().uuid(),
    pipelineId: z.string().uuid(),
    enabled: z.boolean().default(false),
    scheduleEnabled: z.boolean().default(false),
    config: aiConfigSchema,
  })
  .strict();
export const aiReconciliationRequestSchema = z
  .object({
    ruleId: z.string().uuid(),
    from: calendarDate.optional(),
    to: calendarDate.optional(),
  })
  .strict()
  .refine((value) => Boolean(value.from) === Boolean(value.to), "ai_scan_window_required");
export const aiValueSchema = z.union([
  z.string().max(4000),
  z.number().finite(),
  z.boolean(),
  z.array(z.string().max(200)).max(30),
  z.null(),
]);
const evidenceIds = z.array(z.string().min(1).max(80)).min(1).max(10);
export const aiActivityDraftSchema = z.object({
  intent: z.enum(["call_customer", "send_quote", "follow_up", "other"]),
  type: z.enum(["task", "call", "email_followup", "meeting", "visit"]),
  title: z.string().trim().min(3).max(255),
  description: z.string().trim().min(3).max(4000),
  dueAt: z.string().datetime({ offset: true }).nullable(),
  confidence: z.number().min(0).max(1),
}).strict();
export const aiWorkRequestDraftSchema = z.object({
  title: z.string().trim().min(3).max(255),
  description: z.string().trim().min(10).max(4000),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  dueAt: z.string().datetime({ offset: true }).nullable(),
}).strict();
export const aiActivityUpdateDraftSchema = z.object({
  activityId: z.string().uuid(),
  action: z.enum(["complete", "reschedule"]),
  dueAt: z.string().datetime({ offset: true }).nullable(),
  title: z.string().trim().min(1).max(255),
}).strict().refine((value) => value.action !== "reschedule" || value.dueAt !== null, "activity_reschedule_requires_due_date");
export const aiWorkRequestUpdateDraftSchema = z.object({
  workRequestId: z.string().uuid(),
  title: z.string().trim().min(1).max(255),
  status: z.enum(["in_progress", "waiting", "done", "canceled"]).nullable(),
  priority: z.enum(["low", "normal", "high", "urgent"]).nullable(),
  dueAt: z.string().datetime({ offset: true }).nullable(),
  waitingReason: z.string().trim().max(2000).nullable(),
}).strict().refine((value) => value.status !== null || value.priority !== null || value.dueAt !== null || value.waitingReason !== null, "work_request_update_requires_change");
const proposalDetails = { evidenceIds, reason: z.string().trim().min(1).max(1000) };
const aiChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("field"), key: z.string().min(1).max(100), value: aiValueSchema, ...proposalDetails }).strict(),
  z.object({ kind: z.literal("stage"), key: z.literal("stageId"), value: z.string().uuid(), ...proposalDetails }).strict(),
  z.object({ kind: z.literal("activity"), key: z.literal("createActivity"), value: aiActivityDraftSchema, ...proposalDetails }).strict(),
  z.object({ kind: z.literal("activity_update"), key: z.literal("updateActivity"), value: aiActivityUpdateDraftSchema, ...proposalDetails }).strict(),
  z.object({ kind: z.literal("work_request"), key: z.literal("createWorkRequest"), value: aiWorkRequestDraftSchema, ...proposalDetails }).strict(),
  z.object({ kind: z.literal("work_request_update"), key: z.literal("updateWorkRequest"), value: aiWorkRequestUpdateDraftSchema, ...proposalDetails }).strict(),
]);
export const aiOutputSchema = z
  .object({
    outcome: z
      .enum([
        "new_lead",
        "qualified",
        "quote_sent",
        "follow_up",
        "schedule_cleaning",
        "job_completed",
        "won",
        "lost",
      ])
      .default("new_lead"),
    confidence: z.number().min(0).max(1).default(0.5),
    outcomeEvidenceIds: z.array(z.string().min(1).max(80)).max(10).default([]),
    summary: z.string().trim().min(1).max(6000),
    criticalPoints: z.array(z.object({ text: z.string().trim().min(1).max(1000), evidenceIds }).strict()).max(10).default([]),
    extractedFields: z
      .array(z.object({ key: fieldKey, value: aiValueSchema, evidenceIds }).strict())
      .max(20),
    evidenceReferences: z
      .array(
        z
          .object({
            id: z.string().min(1).max(80),
            sourceId: z.string().min(1).max(180),
            quote: z.string().trim().min(1).max(1000),
          })
          .strict(),
      )
      .max(40),
    proposedChanges: z
      .array(aiChangeSchema)
      .max(41),
    nextAction: z.string().max(2000).nullable(),
    ambiguities: z.array(z.string().max(1000)).max(20),
    requiresReview: z.boolean(),
  })
  .strict();
export const aiReviewSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    action: z.enum(["apply", "discard"]),
    changes: z
      .array(
        z
          .object({ index: z.number().int().min(0).max(40), value: z.union([aiValueSchema, aiActivityDraftSchema, aiActivityUpdateDraftSchema, aiWorkRequestDraftSchema, aiWorkRequestUpdateDraftSchema]).optional() })
          .strict(),
      )
      .max(41)
      .default([]),
  })
  .strict();

// Deliberately not a tool/function schema. Every property is required for strict Responses output.
const str = { type: "string" };
const value = {
  anyOf: [
    str,
    { type: "number" },
    { type: "boolean" },
    { type: "array", items: str },
    { type: "null" },
  ],
};
const strings = { type: "array", items: str };
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const aiOutputJsonSchema = object({
  outcome: {
    type: "string",
    enum: [
      "new_lead",
      "qualified",
      "quote_sent",
      "follow_up",
      "schedule_cleaning",
      "job_completed",
      "won",
      "lost",
    ],
  },
  confidence: { type: "number", minimum: 0, maximum: 1 },
  outcomeEvidenceIds: strings,
  summary: str,
  criticalPoints: { type: "array", items: object({ text: str, evidenceIds: strings }) },
  extractedFields: { type: "array", items: object({ key: str, value, evidenceIds: strings }) },
  evidenceReferences: { type: "array", items: object({ id: str, sourceId: str, quote: str }) },
  proposedChanges: {
    type: "array",
    items: { anyOf: [
      object({ kind: { type: "string", enum: ["field", "stage"] }, key: str, value, evidenceIds: strings, reason: str }),
      object({ kind: { type: "string", enum: ["activity"] }, key: { type: "string", enum: ["createActivity"] }, value: object({
        intent: { type: "string", enum: ["call_customer", "send_quote", "follow_up", "other"] },
        type: { type: "string", enum: ["task", "call", "email_followup", "meeting", "visit"] },
        title: str, description: str, dueAt: { anyOf: [str, { type: "null" }] }, confidence: { type: "number" },
      }), evidenceIds: strings, reason: str }),
      object({ kind: { type: "string", enum: ["work_request"] }, key: { type: "string", enum: ["createWorkRequest"] }, value: object({
        title: str, description: str, priority: { type: "string", enum: ["low", "normal", "high", "urgent"] }, dueAt: { anyOf: [str, { type: "null" }] },
      }), evidenceIds: strings, reason: str }),
      object({ kind: { type: "string", enum: ["activity_update"] }, key: { type: "string", enum: ["updateActivity"] }, value: object({
        activityId: str, action: { type: "string", enum: ["complete", "reschedule"] }, dueAt: { anyOf: [str, { type: "null" }] }, title: str,
      }), evidenceIds: strings, reason: str }),
      object({ kind: { type: "string", enum: ["work_request_update"] }, key: { type: "string", enum: ["updateWorkRequest"] }, value: object({
        workRequestId: str, title: str, status: { anyOf: [{ type: "string", enum: ["in_progress", "waiting", "done", "canceled"] }, { type: "null" }] },
        priority: { anyOf: [{ type: "string", enum: ["low", "normal", "high", "urgent"] }, { type: "null" }] }, dueAt: { anyOf: [str, { type: "null" }] }, waitingReason: { anyOf: [str, { type: "null" }] },
      }), evidenceIds: strings, reason: str }),
    ] },
  },
  nextAction: { anyOf: [str, { type: "null" }] },
  ambiguities: strings,
  requiresReview: { type: "boolean" },
});
