import { z } from "zod";

export const workRequestStatusSchema = z.enum(["new", "todo", "in_progress", "waiting", "done", "archived", "canceled"]);
export const workRequestPrioritySchema = z.enum(["low", "normal", "high", "urgent"]);

const uuidOptional = z.string().uuid().nullable().optional();
const dateOptional = z.string().datetime().nullable().optional();

export const resourceVisibilitySchema = z.enum(["workspace", "team", "personal"]);
export const createWorkRequestBoardSchema = z.object({ name: z.string().trim().min(1).max(255), description: z.string().max(10000).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(), visibility: resourceVisibilitySchema.optional(), ownerMembershipId: z.string().uuid().nullable().optional(), teamId: z.string().uuid().nullable().optional(), isDefault: z.boolean().optional() }).strict();
export const updateWorkRequestBoardSchema = createWorkRequestBoardSchema.partial();
export const listWorkRequestBoardsQuerySchema = z.object({ visibility: resourceVisibilitySchema.optional(), teamId: z.string().uuid().optional() });

export const createWorkRequestSchema = z.object({
  boardId: z.string().uuid().optional(),
  categoryId: uuidOptional,
  contactId: uuidOptional,
  customFields: z.record(z.unknown()).default({}),
  description: z.string().max(10000).optional().nullable(),
  dueDate: dateOptional,
  organizationId: uuidOptional,
  ownerMembershipId: uuidOptional,
  priority: workRequestPrioritySchema.default("normal"),
  relatedProjectRef: z.string().max(255).optional().nullable(),
  startDate: dateOptional,
  status: workRequestStatusSchema.default("new"),
  title: z.string().trim().min(1).max(255),
  waitingReason: z.string().max(2000).optional().nullable(),
}).strict();

export const updateWorkRequestSchema = createWorkRequestSchema.partial();

export const listWorkRequestsQuerySchema = z.object({
  boardId: z.string().uuid().optional(),
  visibility: resourceVisibilitySchema.optional(),
  teamId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  creatorMembershipId: z.string().uuid().optional(),
  dueFrom: z.string().datetime().optional(),
  dueTo: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  organizationId: z.string().uuid().optional(),
  overdue: z.enum(["true", "false"]).optional(),
  ownerMembershipId: z.string().uuid().optional(),
  priority: workRequestPrioritySchema.optional(),
  quickView: z.enum(["my_work", "today", "this_week", "overdue", "waiting", "all"]).optional(),
  search: z.string().optional(),
  status: workRequestStatusSchema.optional(),
});

export const createWorkRequestCategorySchema = z.object({ color: z.string().default("#64748b"), name: z.string().min(1).max(120), order: z.coerce.number().int().default(0) });
export const updateWorkRequestCategorySchema = createWorkRequestCategorySchema.partial();

export const createChecklistItemSchema = z.object({ title: z.string().min(1).max(255), order: z.coerce.number().int().default(0) });
export const updateChecklistItemSchema = z.object({ isCompleted: z.boolean().optional(), order: z.coerce.number().int().optional(), title: z.string().min(1).max(255).optional() });

export const createWorkRequestCommentSchema = z.object({ body: z.string().min(1).max(5000) });

export type CreateWorkRequestInput = z.infer<typeof createWorkRequestSchema>;
export type UpdateWorkRequestInput = z.infer<typeof updateWorkRequestSchema>;
export type ListWorkRequestsQuery = z.infer<typeof listWorkRequestsQuerySchema>;
