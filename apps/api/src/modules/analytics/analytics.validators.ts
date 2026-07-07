import { z } from "zod";

export const analyticsQuerySchema = z.object({
  comparePeriod: z.boolean().optional(),
  dataset: z.string().min(1),
  dimensions: z.array(z.string()).default([]),
  filters: z.record(z.unknown()).default({}),
  limit: z.number().int().positive().max(500).default(100),
  metrics: z.array(z.string()).min(1),
  timeGrain: z.enum(["day", "week", "month"]).default("day"),
});

export type AnalyticsQueryInput = z.infer<typeof analyticsQuerySchema>;
