import { z } from "zod";

const recipientSchema = z.object({
  email: z.string().email().transform((value) => value.toLowerCase()),
  name: z.string().optional(),
});

export const createEmailAccountSchema = z.object({
  displayName: z.string().optional(),
  email: z.string().email().transform((value) => value.toLowerCase()),
  imapHost: z.string().min(1).optional(),
  imapPassword: z.string().optional(),
  imapPort: z.coerce.number().int().positive().optional(),
  imapSecure: z.boolean().default(true),
  imapUsername: z.string().optional(),
  ownerMembershipId: z.string().uuid().optional(),
  replyTo: z.string().email().optional(),
  smtpHost: z.string().min(1).optional(),
  smtpPassword: z.string().optional(),
  smtpPort: z.coerce.number().int().positive().optional(),
  smtpSecure: z.boolean().default(true),
  smtpUsername: z.string().optional(),
  type: z.enum(["personal", "shared", "marketing"]),
});

export const updateEmailAccountSchema = createEmailAccountSchema.partial();

export const sendEmailSchema = z.object({
  accountId: z.string().uuid(),
  bcc: z.array(recipientSchema).default([]),
  cc: z.array(recipientSchema).default([]),
  contactId: z.string().uuid().optional(),
  htmlBody: z.string().optional(),
  leadId: z.string().uuid().optional(),
  organizationId: z.string().uuid().optional(),
  subject: z.string().min(1),
  textBody: z.string().optional(),
  to: z.array(recipientSchema).min(1),
});

export const syncAccountSchema = z.object({
  limit: z.coerce.number().int().positive().max(100).default(25),
});

export const listThreadsQuerySchema = z.object({
  accountId: z.string().uuid().optional(),
  folder: z.enum(["all", "inbox", "sent", "spam"]).default("all"),
});

export const updateMessageReadSchema = z.object({ read: z.boolean() });

export const createTemplateSchema = z.object({
  htmlBody: z.string().optional(),
  name: z.string().min(1),
  status: z.enum(["draft", "active", "archived"]).default("draft"),
  subject: z.string().min(1),
  textBody: z.string().optional(),
  variables: z.array(z.string()).default([]),
});

export const updateTemplateSchema = createTemplateSchema.partial();

export const campaignSegmentSchema = z.object({
  contactIds: z.array(z.string().uuid()).default([]),
  contactTags: z.array(z.string()).default([]),
  leadIds: z.array(z.string().uuid()).default([]),
  leadTags: z.array(z.string()).default([]),
  ownerMembershipId: z.string().uuid().optional(),
  pipelineId: z.string().uuid().optional(),
  stageId: z.string().uuid().optional(),
}).default({});

export const createCampaignSchema = z.object({
  emailAccountId: z.string().uuid(),
  name: z.string().min(1),
  resendUnopenedAfterHours: z.coerce.number().int().positive().optional(),
  scheduledAt: z.string().datetime().optional(),
  segmentConfig: campaignSegmentSchema,
  status: z.enum(["draft", "scheduled"]).default("draft"),
  subject: z.string().min(1),
  templateId: z.string().uuid(),
});

export const updateCampaignSchema = createCampaignSchema.partial();

export const runJobsSchema = z.object({ limit: z.coerce.number().int().positive().max(100).default(25) });

export type CreateEmailAccountInput = z.infer<typeof createEmailAccountSchema>;
export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;
export type SendEmailInput = z.infer<typeof sendEmailSchema>;
