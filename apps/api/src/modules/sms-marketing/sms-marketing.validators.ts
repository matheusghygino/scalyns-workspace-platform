import { z } from "zod";

const phoneRecipientSchema = z.object({
  name: z.string().optional(),
  phone: z.string().trim().min(3),
});

export const smsCampaignSegmentSchema = z.object({
  allContacts: z.boolean().default(false),
  allLeads: z.boolean().default(false),
  contactIds: z.array(z.string().uuid()).default([]),
  contactTags: z.array(z.string()).default([]),
  leadIds: z.array(z.string().uuid()).default([]),
  leadTags: z.array(z.string()).default([]),
  manualRecipients: z.array(phoneRecipientSchema).default([]),
  country: z.enum(["US", "BR"]).default("US"),
  ownerMembershipId: z.string().uuid().optional(),
  pipelineId: z.string().uuid().optional(),
  stageId: z.string().uuid().optional(),
}).default({});

export const createSmsTemplateSchema = z.object({
  body: z.string().trim().min(1).max(1600),
  name: z.string().trim().min(1),
  status: z.enum(["draft", "active", "archived"]).default("draft"),
  variables: z.array(z.string()).default([]),
});

export const updateSmsTemplateSchema = createSmsTemplateSchema.partial();

export const createSmsCampaignSchema = z.object({
  body: z.string().trim().min(1).max(1600),
  channelId: z.string().uuid(),
  name: z.string().trim().min(1),
  scheduledAt: z.string().datetime().optional(),
  segmentConfig: smsCampaignSegmentSchema,
  status: z.enum(["draft", "scheduled"]).default("draft"),
  templateId: z.string().uuid().optional(),
});

export const updateSmsCampaignSchema = createSmsCampaignSchema.partial();

export const smsCampaignEstimateSchema = z.object({ segmentConfig: smsCampaignSegmentSchema });

export const smsCampaignTestSchema = z.object({
  name: z.string().optional(),
  phone: z.string().trim().min(3),
});

export const runSmsJobsSchema = z.object({ limit: z.coerce.number().int().positive().max(100).default(25) });
export const retrySmsFailuresSchema = z.object({ recipientIds: z.array(z.string().uuid()).min(1).max(500).optional() }).default({});

export const smsOverviewQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const smsSuppressionsQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(200).default(50),
  search: z.string().trim().max(200).optional(),
});

export type CreateSmsCampaignInput = z.infer<typeof createSmsCampaignSchema>;
export type CreateSmsTemplateInput = z.infer<typeof createSmsTemplateSchema>;
export type SmsCampaignEstimateInput = z.infer<typeof smsCampaignEstimateSchema>;
export type SmsCampaignSegment = z.infer<typeof smsCampaignSegmentSchema>;
export type SmsCampaignTestInput = z.infer<typeof smsCampaignTestSchema>;
