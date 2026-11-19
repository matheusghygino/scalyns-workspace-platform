export type WidgetType = "kpi" | "line_chart" | "bar_chart" | "donut_chart" | "table";

export interface AnalyticsMetric {
  defaultWidget?: WidgetType;
  dimensions?: string[];
  format: "currency" | "decimal" | "number" | "percentage";
  key: string;
  label: string;
  valueType?: string;
}

export interface AnalyticsDataset {
  connectorKey?: string;
  description: string;
  key: string;
  label: string;
  metrics: AnalyticsMetric[];
  sourceType: "external" | "external_future" | "internal";
  status: string;
}

export interface WidgetData {
  columns: Array<{ key: string; type: string }>;
  dataset: string;
  meta: Record<string, unknown>;
  rows: Array<Record<string, unknown>>;
}

export interface DashboardWidget {
  config: Record<string, unknown>;
  data?: WidgetData;
  datasetKey: string;
  filters: Record<string, unknown>;
  id: string;
  metricKey: string;
  position: { order?: number };
  size: { cols?: number; rows?: number };
  title: string;
  type: WidgetType;
}

export interface DashboardSummary {
  canEdit: boolean;
  id: string;
  isDefault: boolean;
  name: string;
  ownerMembershipId?: string | null;
  slug: string;
  visibility: "personal" | "workspace";
}

export interface DashboardFilters {
  activityTags?: Array<{ tag: string }>;
  contactTags?: Array<{ tag: string }>;
  leadTags?: Array<{ tag: string }>;
  owners?: Array<{ email?: string; id: string; name?: string }>;
  pipelines?: Array<{ id: string; name: string }>;
  sources?: string[];
  stages?: Array<{ id: string; name: string; pipelineId: string }>;
}

export interface InsightItem {
  closed?: number;
  deltaPct?: number;
  key: string;
  label?: string;
  previous?: number;
  severity: "danger" | "info" | "success" | "warning";
  value?: number;
}

export interface DashboardPayload {
  dashboard: DashboardSummary;
  dashboards: DashboardSummary[];
  filters: DashboardFilters;
  insights: { generatedAt: string; items: InsightItem[] };
  lastRefreshedAt: string;
  widgets: DashboardWidget[];
}

export interface ReportKpi { deltaPct?: number; format: "currency" | "decimal" | "number" | "percentage"; key: string; label: string; previous?: number; value: number }

export interface ReportSection {
  columns?: Array<{ format?: string; key: string; label: string }>;
  id: string;
  kpis?: ReportKpi[];
  rows?: Array<Record<string, unknown>>;
  title: string;
  type: "kpis" | "series" | "table";
}

export interface DashboardReport {
  attention: Array<{ key: string; label: string; severity: string; value: string }>;
  definitions: Array<{ label: string; text: string }>;
  filters: Array<{ label: string; value: string }>;
  generatedAt: string;
  periodLabel: string;
  sections: ReportSection[];
  template: string;
  title: string;
  workspaceName: string;
}

export type ReportTemplateKey = "executive" | "marketing" | "operations" | "origins" | "sales" | "team";

export type DashboardPeriod = { from?: string; preset: "7" | "30" | "90" | "custom"; to?: string };

export interface DashboardFilterState {
  from: string;
  ownerMembershipId: string;
  pipelineId: string;
  source: string;
  tag: string;
  to: string;
  timezone?: string;
}

export function defaultFilterState(): DashboardFilterState {
  const timezone = "America/New_York";
  const to = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const from = new Date(`${to}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 29);
  return { from: from.toISOString().slice(0, 10), ownerMembershipId: "", pipelineId: "", source: "", tag: "", to, timezone };
}

export function dashboardQuery(filters: DashboardFilterState, extra: { comparePeriod?: boolean; dashboardId?: string; locale?: string } = {}) {
  const query = new URLSearchParams();
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  query.set("timezone", filters.timezone ?? "America/New_York");
  if (extra.comparePeriod) query.set("comparePeriod", "true");
  if (extra.dashboardId) query.set("dashboardId", extra.dashboardId);
  if (extra.locale) query.set("locale", extra.locale);
  for (const key of ["pipelineId", "ownerMembershipId", "source", "tag"] as const) if (filters[key]) query.set(key, filters[key]);
  return query.toString();
}

export function toInputDate(date: Date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

export function widgetSpan(cols: number | undefined) {
  const size = Math.min(12, Math.max(2, cols ?? 3));
  if (size >= 12) return "xl:col-span-6 [@media(min-width:1800px)]:col-span-12";
  if (size >= 6) return "xl:col-span-3 [@media(min-width:1800px)]:col-span-6";
  if (size >= 4) return "xl:col-span-2 [@media(min-width:1800px)]:col-span-4";
  return "xl:col-span-2 [@media(min-width:1800px)]:col-span-3";
}
