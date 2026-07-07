import { z } from "zod";

export const createConnectorConfigSchema = z.object({
  connectorKey: z.string().min(1),
  label: z.string().min(1).max(120),
  config: z.record(z.unknown()).default({}),
});

export const updateConnectorConfigSchema = z.object({
  label: z.string().min(1).max(120).optional(),
  config: z.record(z.unknown()).optional(),
  enabled: z.boolean().optional(),
});

export const oauthInitiateSchema = z.object({
  connectorConfigId: z.string().uuid(),
  redirectUri: z.string().url().optional(),
});
