import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().min(1),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
});

export const switchWorkspaceSchema = z.object({
  workspaceId: z.string().uuid(),
});

const productApp = z.enum(["crm", "erp"]);

export const createInvitationSchema = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
  roleId: z.string().uuid(),
  teamId: z.string().uuid().optional(),
  visibilityScope: z.enum(["self", "team", "workspace"]).default("self"),
  appKeys: z.array(productApp).max(2).default([]),
});

export const updateMembershipAppsSchema = z.object({
  grants: z.object({ crm: z.boolean().optional(), erp: z.boolean().optional() }).strict(),
}).strict();
