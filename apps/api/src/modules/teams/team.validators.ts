import { z } from "zod";

export const createTeamSchema = z.object({
  description: z.string().optional(),
  name: z.string().min(1),
});

export const updateTeamSchema = z.object({
  description: z.string().optional(),
  name: z.string().min(1).optional(),
});

export const teamMemberSchema = z.object({
  isManager: z.boolean().default(false),
  membershipId: z.string().uuid(),
});
