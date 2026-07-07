import { z } from "zod";

export const widgetTypeSchema = z.enum(["kpi", "line_chart", "bar_chart", "donut_chart", "table"]);

export const createDashboardWidgetSchema = z.object({
  config: z.record(z.unknown()).default({}),
  datasetKey: z.string().min(1),
  filters: z.record(z.unknown()).default({}),
  metricKey: z.string().min(1),
  position: z.record(z.unknown()).default({}),
  size: z.record(z.unknown()).default({ cols: 3, rows: 1 }),
  title: z.string().min(1).max(160),
  type: widgetTypeSchema,
});

export const updateDashboardWidgetSchema = createDashboardWidgetSchema.partial();

export type CreateDashboardWidgetInput = z.infer<typeof createDashboardWidgetSchema>;
export type UpdateDashboardWidgetInput = z.infer<typeof updateDashboardWidgetSchema>;
