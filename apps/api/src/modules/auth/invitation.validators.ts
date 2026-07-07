import { z } from "zod";

export const acceptInvitationSchema = z.object({
  name: z.string().min(1).optional(),
  password: z.string().min(8).optional(),
});
