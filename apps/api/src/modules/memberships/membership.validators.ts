import { z } from "zod";

export const updateMembershipSchema = z.object({
  roleId: z.string().uuid().optional(),
  status: z.enum(["active", "invited", "disabled", "archived"]).optional(),
  visibilityScope: z.enum(["self", "team", "workspace"]).optional(),
});
