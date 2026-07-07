import { z } from "zod";

export const registerOwnerSchema = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
  name: z.string().min(1),
  password: z.string().min(8),
  workspaceName: z.string().min(1),
});

export const loginSchema = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
  password: z.string().min(1),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
});

export const resetPasswordSchema = z.object({
  password: z.string().min(8),
  token: z.string().min(1),
});
