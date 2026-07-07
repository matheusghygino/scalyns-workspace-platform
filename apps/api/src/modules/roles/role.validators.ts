import { z } from "zod";

export const createRoleSchema = z.object({
  description: z.string().optional(),
  key: z.string().min(1).regex(/^[a-z0-9_-]+$/),
  name: z.string().min(1),
  permissionIds: z.array(z.string().uuid()).default([]),
});

export const updateRoleSchema = z.object({
  description: z.string().optional(),
  name: z.string().min(1).optional(),
  permissionIds: z.array(z.string().uuid()).optional(),
});
