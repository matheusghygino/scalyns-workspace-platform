import { z } from "zod";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && value >= "1900-01-01" && value <= "2200-12-31";
}, "invalid_date");
const fields = {
  from: day.default(() => `${new Date().toISOString().slice(0, 7)}-01`),
  to: day.default(() => new Date().toISOString().slice(0, 10)),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  grain: z.enum(["auto", "day", "week", "month"]).default("auto"),
};
function validatePeriod(input: { from: string; to: string }, context: z.RefinementCtx) {
  const days = (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 + 1;
  if (days < 1 || days > 366) context.addIssue({ code: "custom", path: ["to"], message: "period_must_be_between_1_and_366_days" });
}
export const erpDashboardQuerySchema = z.object(fields).superRefine(validatePeriod);
export const erpDashboardDetailsSchema = z.object({
  ...fields,
  kind: z.enum(["invoices", "receipts", "expenses", "orders", "receivables", "payables", "inventory"]),
  overdue: z.enum(["true", "false"]).default("false"),
  stockRisk: z.enum(["all", "low", "out"]).default("all"),
  recordId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).superRefine(validatePeriod);
export type ErpDashboardQuery = z.infer<typeof erpDashboardQuerySchema>;
export type ErpDashboardDetailsQuery = z.infer<typeof erpDashboardDetailsSchema>;

export function dashboardPeriods(query: ErpDashboardQuery) {
  const length = Date.parse(query.to) - Date.parse(query.from) + 86_400_000;
  return {
    previous: { from: new Date(Date.parse(query.from) - length).toISOString().slice(0, 10), to: new Date(Date.parse(query.from) - 86_400_000).toISOString().slice(0, 10) },
    grain: query.grain === "auto" ? length <= 45 * 86_400_000 ? "day" : length <= 120 * 86_400_000 ? "week" : "month" : query.grain,
  } as const;
}
