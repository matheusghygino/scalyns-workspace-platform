import { z } from "zod";

const conditionSchema = z.object({
  field: z.string().min(1),
  operator: z.enum(["equals", "not_equals", "contains", "exists", "greater_than", "less_than"]),
  value: z.unknown().optional(),
});

const actionSchema = z.object({
  config: z.record(z.unknown()).default({}),
  module: z.enum(["pipeline", "contacts", "activities", "email", "webhooks", "system"]),
  type: z.string().min(1).max(80),
});

export const createAutomationSchema = z.object({
  actions: z.array(actionSchema).max(20).default([]),
  conditions: z.array(conditionSchema).max(10).default([]),
  description: z.string().max(1000).optional(),
  name: z.string().min(1).max(120),
  status: z.enum(["draft", "active", "paused"]).default("draft"),
  triggerConfig: z.record(z.unknown()).default({}),
  triggerType: z.string().min(1).max(80),
});

export const updateAutomationSchema = createAutomationSchema.partial();

export const createWebhookSchema = z.object({
  enabled: z.boolean().default(true),
  eventTypes: z.array(z.string().min(1)).default([]),
  name: z.string().min(1).max(120),
  secret: z.string().max(240).optional(),
  url: z.string().url(),
});

export const updateWebhookSchema = createWebhookSchema.partial();

export type CreateAutomationInput = z.infer<typeof createAutomationSchema>;
export type UpdateAutomationInput = z.infer<typeof updateAutomationSchema>;
export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;
export type UpdateWebhookInput = z.infer<typeof updateWebhookSchema>;
