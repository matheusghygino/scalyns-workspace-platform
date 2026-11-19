import { z } from "zod";

export const widgetTypeSchema = z.enum(["kpi", "line_chart", "bar_chart", "donut_chart", "table"]);

export const createDashboardSchema = z.object({
  name: z.string().trim().min(1).max(120),
  template: z.enum(["minimal", "operations", "sales"]).default("sales"),
  visibility: z.enum(["personal", "workspace"]).default("personal"),
});

export const updateDashboardSchema = z.object({
  isDefault: z.boolean().optional(),
  name: z.string().trim().min(1).max(120).optional(),
});

export const createDashboardWidgetSchema = z.object({
  config: z.record(z.unknown()).default({}),
  dashboardId: z.string().uuid().optional(),
  datasetKey: z.string().min(1),
  filters: z.record(z.unknown()).default({}),
  metricKey: z.string().min(1),
  position: z.record(z.unknown()).default({}),
  size: z.record(z.unknown()).default({ cols: 3, rows: 1 }),
  title: z.string().min(1).max(160),
  type: widgetTypeSchema,
});

export const updateDashboardWidgetSchema = createDashboardWidgetSchema.partial();

export type CreateDashboardInput = z.infer<typeof createDashboardSchema>;
export type UpdateDashboardInput = z.infer<typeof updateDashboardSchema>;
export type CreateDashboardWidgetInput = z.infer<typeof createDashboardWidgetSchema>;
export type UpdateDashboardWidgetInput = z.infer<typeof updateDashboardWidgetSchema>;
