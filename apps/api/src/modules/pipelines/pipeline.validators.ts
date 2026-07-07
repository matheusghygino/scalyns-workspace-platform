import { z } from "zod";

export const createPipelineSchema = z.object({ color: z.string().optional(), description: z.string().optional(), icon: z.string().optional(), isDefault: z.boolean().optional(), name: z.string().min(1) });
export const updatePipelineSchema = createPipelineSchema.partial();

export const createStageSchema = z.object({ name: z.string().min(1), color: z.string().optional(), order: z.number().int().optional(), probability: z.number().int().min(0).max(100).optional(), type: z.enum(["open", "won", "lost", "archived"]).optional() });
export const updateStageSchema = z.object({ name: z.string().min(1).optional(), color: z.string().optional(), order: z.number().int().optional(), probability: z.number().int().min(0).max(100).optional(), type: z.enum(["open", "won", "lost", "archived"]).optional() });

export const leadContactLinkSchema = z.object({ contactId: z.string().uuid(), role: z.enum(["primary", "influencer", "decision_maker", "other"]).default("other") });

export const createLeadSchema = z.object({
  contactLinks: z.array(leadContactLinkSchema).default([]),
  customFields: z.record(z.unknown()).default({}),
  description: z.string().optional(),
  lostReason: z.string().optional(),
  organizationId: z.string().uuid().optional(),
  ownerMembershipId: z.string().uuid().optional(),
  pipelineId: z.string().uuid(),
  primaryContactId: z.string().uuid().optional(),
  source: z.string().optional(),
  stageId: z.string().uuid(),
  tags: z.array(z.string().min(1)).default([]),
  title: z.string().min(1),
  valueAmount: z.union([z.number(), z.string()]).optional(),
  valueCurrency: z.string().default("BRL"),
});

export const updateLeadSchema = createLeadSchema.partial().extend({ customFields: z.record(z.unknown()).optional() });
export const moveLeadSchema = z.object({ lostReason: z.string().optional(), stageId: z.string().uuid() });
export const listLeadsQuerySchema = z.object({ pipelineId: z.string().uuid().optional(), stageId: z.string().uuid().optional(), search: z.string().optional(), sortBy: z.enum(["title", "contact", "organization", "tags", "stage", "value", "source", "status", "createdAt", "updatedAt"]).default("updatedAt"), sortDirection: z.enum(["asc", "desc"]).default("desc"), page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(5000).default(100) });
export const createPipelineTagSchema = z.object({ name: z.string().min(1), color: z.string().regex(/^#[0-9a-f]{6}$/i).default("#3b82f6") });
export const updatePipelineTagSchema = createPipelineTagSchema.partial();
