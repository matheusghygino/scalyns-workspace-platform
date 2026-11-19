import { z } from "zod";

export const syncCommunicationsSchema = z.object({
  connectorConfigId: z.string().uuid().optional(),
  limit: z.coerce.number().int().positive().max(50).default(20),
  contactsPages: z.coerce.number().int().positive().max(20).optional(),
});

export const listConversationsQuerySchema = z.object({
  channel: z.string().optional(),
  channelId: z.string().uuid().optional(),
  provider: z.string().optional(),
  q: z.string().trim().optional(),
  status: z.enum(["all", "open", "done"]).default("all"),
  unread: z.preprocess((value) => value === "true" ? true : value === "false" ? false : value, z.boolean().optional()),
  unresponded: z.preprocess((value) => value === "true" ? true : value === "false" ? false : value, z.boolean().optional()),
  limit: z.coerce.number().int().min(1).max(100).default(100),
  cursor: z.string().max(2000).optional(),
});
export type ListConversationsInput = z.infer<typeof listConversationsQuerySchema>;

export const sendSmsSchema = z.object({
  channelId: z.string().uuid(),
  content: z.string().trim().min(1).max(1600),
  to: z.array(z.string().trim().min(3)).min(1).max(10),
  conversationId: z.string().uuid().optional(),
});

export type SendSmsInput = z.infer<typeof sendSmsSchema>;
export type SyncCommunicationsInput = z.infer<typeof syncCommunicationsSchema>;
