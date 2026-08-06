import { fetchJson, t } from "@scalyns/sdk";
import { FormEvent, ReactElement, useEffect, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type WidgetType = "kpi" | "line_chart" | "bar_chart" | "donut_chart" | "table";
interface AnalyticsDataset {
  connectorKey?: string;
  description: string;
  key: string;
  label: string;
  metrics: AnalyticsMetric[];
  sourceType: "internal" | "external" | "external_future";
  status: string;
}
interface AnalyticsMetric {
  defaultWidget?: WidgetType;
  dimensions?: string[];
  format: string;
  key: string;
  label: string;
  valueType?: string;
}
interface DashboardWidget {
  config: Record<string, unknown>;
  data?: { meta?: Record<string, unknown>; rows: Array<Record<string, unknown>> };
  datasetKey: string;
  filters: Record<string, unknown>;
  id: string;
  metricKey: string;
  position: { order?: number };
  size: { cols?: number; rows?: number };
  title: string;
  type: WidgetType;
}
interface DashboardPayload {
  filters: {
    activityTags?: Array<{ tag: string }>;
    contactTags?: Array<{ tag: string }>;
    leadTags?: Array<{ tag: string }>;
    owners?: Array<{ email?: string; id: string; name?: string }>;
    pipelines?: Array<{ id: string; name: string }>;
    sources?: string[];
    stages?: Array<{ id: string; name: string; pipelineId: string }>;
  };
  lastRefreshedAt?: string;
  widgets: DashboardWidget[];
}

const colors = ["#0f172a", "#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed", "#0891b2"];
const pageStorageKey = "scalyns_crm_page";

const AUTO_REFRESH_MS = 60_000;

export function DashboardPage(props: { workspaceId: string }) {
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [datasets, setDatasets] = useState<AnalyticsDataset[]>([]);
  const [filters, setFilters] = useState(() => defaultFilters());
  const [comparePeriod, setComparePeriod] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<{ mode: "add" | "edit"; widget?: DashboardWidget } | null>(
    null,
  );
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState("");

  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const compareRef = useRef(comparePeriod);
  compareRef.current = comparePeriod;

  async function loadAll() {
    setLoading(true);
    setError("");
    const cp = compareRef.current;
    const query = dashboardQuery(filtersRef.current, cp);
    try {
      const [dashboardResponse, datasetsResponse] = await Promise.all([
        fetchJson(`/dashboard?${query}`, { workspaceId: props.workspaceId }),
        fetchJson("/analytics/datasets", { workspaceId: props.workspaceId }),
      ]);
      const dashboardPayload = await dashboardResponse.json();
      const datasetsPayload = await datasetsResponse.json();
      if (!dashboardResponse.ok) throw new Error(getApiErrorMessage(dashboardPayload));
      if (!datasetsResponse.ok) throw new Error(getApiErrorMessage(datasetsPayload));
      setPayload(dashboardPayload);
      setDatasets(datasetsPayload.datasets ?? []);
      setLastRefreshed(dashboardPayload.lastRefreshedAt ?? new Date().toISOString());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("dashboard.error_load"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [props.workspaceId]);

  useEffect(() => {
    timerRef.current = setInterval(() => {
      void loadAll();
    }, AUTO_REFRESH_MS);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [props.workspaceId]);

  async function handleFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await loadAll();
  }

  async function submitWidget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const datasetKey = stringValue(form, "datasetKey");
    const metricKey = stringValue(form, "metricKey");
    const type = stringValue(form, "type") as WidgetType;
    const metric = datasets
      .find((dataset) => dataset.key === datasetKey)
      ?.metrics.find((item) => item.key === metricKey);
    const body = {
      config: { dimensions: metric?.dimensions ?? [] },
      datasetKey,
      metricKey,
      size: { cols: Number(stringValue(form, "cols") || 3), rows: 1 },
      title: stringValue(form, "title"),
      type,
    };
    const editingWidget = modal?.mode === "edit" ? modal.widget : undefined;
    const response = await fetchJson(
      editingWidget ? `/dashboard/widgets/${editingWidget.id}` : "/dashboard/widgets",
      {
        body,
        csrf: true,
        method: editingWidget ? "PATCH" : "POST",
        workspaceId: props.workspaceId,
      },
    );
    if (!response.ok) {
      setError(getApiErrorMessage(await response.json()));
      return;
    }
    setModal(null);
    await loadAll();
  }

  async function removeWidget(widget: DashboardWidget) {
    if (!confirm(t("dashboard.remove_widget_confirm"))) return;
    const response = await fetchJson(`/dashboard/widgets/${widget.id}`, {
      csrf: true,
      method: "DELETE",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      setError(getApiErrorMessage(await response.json()));
      return;
    }
    await loadAll();
  }

  async function resetDashboard() {
    if (!confirm(t("dashboard.reset_confirm"))) return;
    const response = await fetchJson("/dashboard/reset", {
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      setError(getApiErrorMessage(await response.json()));
      return;
    }
    await loadAll();
  }

  async function exportDashboardReport(format: "csv" | "html" | "xlsx") {
    setError("");
    const query = dashboardQuery(filters, comparePeriod);
    const response = await fetchJson(`/dashboard/report.${format}${query ? `?${query}` : ""}`, {
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      setError(t("dashboard.error_export_report"));
      return;
    }
    downloadBlob(await response.blob(), `dashboard-report-${toInputDate(new Date())}.${format}`);
  }

  const externalDatasets = datasets.filter((dataset) => dataset.sourceType === "external_future");
  const widgetDatasets = datasets.filter((dataset) => dataset.status === "available");

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[28px] border border-surface-border bg-white shadow-sm">
        <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-4 text-white sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-300">
                {t("dashboard.eyebrow")}
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                {t("dashboard.title")}
              </h2>
              <p className="mt-2 max-w-3xl text-sm text-slate-300">{t("dashboard.description")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-400">
                {lastRefreshed
                  ? `${t("dashboard.last_refreshed")} ${new Date(lastRefreshed).toLocaleTimeString()}`
                  : ""}
              </span>
              <button
                className="rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-slate-950"
                type="button"
                onClick={() => void loadAll()}
              >
                {t("common.refresh")}
              </button>
              <button
                className="rounded-2xl border border-white/20 px-4 py-2 text-sm font-semibold text-white"
                disabled={!payload?.widgets.length}
                type="button"
                onClick={() => void exportDashboardReport("csv")}
              >
                {t("dashboard.export_full_csv")}
              </button>
              <button
                className="rounded-2xl border border-white/20 px-4 py-2 text-sm font-semibold text-white"
                disabled={!payload?.widgets.length}
                type="button"
                onClick={() => void exportDashboardReport("html")}
              >
                {t("dashboard.export_report")}
              </button>
              <button
                className="rounded-2xl border border-white/20 px-4 py-2 text-sm font-semibold text-white"
                disabled={!payload?.widgets.length}
                type="button"
                onClick={() => void exportDashboardReport("xlsx")}
              >
                {t("dashboard.export_xlsx")}
              </button>
              <button
                className="hidden rounded-2xl border border-white/20 px-4 py-2 text-sm font-semibold text-white md:inline-flex"
                type="button"
                onClick={() => setModal({ mode: "add" })}
              >
                {t("dashboard.add_widget")}
              </button>
              <button
                className="hidden rounded-2xl border border-white/20 px-4 py-2 text-sm font-semibold text-white md:inline-flex"
                type="button"
                onClick={() => void resetDashboard()}
              >
                {t("dashboard.reset")}
              </button>
            </div>
          </div>
        </div>
        <form
          className="grid gap-3 p-3 sm:p-4 md:grid-cols-2 xl:grid-cols-4 [@media(min-width:1800px)]:grid-cols-7"
          onSubmit={handleFilters}
        >
          <DateInput
            label={t("dashboard.from")}
            value={filters.from}
            onChange={(value) => setFilters((current) => ({ ...current, from: value }))}
          />
          <DateInput
            label={t("dashboard.to")}
            value={filters.to}
            onChange={(value) => setFilters((current) => ({ ...current, to: value }))}
          />
          <Select
            label={t("common.pipeline")}
            value={filters.pipelineId}
            onChange={(value) => setFilters((current) => ({ ...current, pipelineId: value }))}
            options={(payload?.filters.pipelines ?? []).map((item) => ({
              label: item.name,
              value: item.id,
            }))}
          />
          <Select
            label={t("common.owner")}
            value={filters.ownerMembershipId}
            onChange={(value) =>
              setFilters((current) => ({ ...current, ownerMembershipId: value }))
            }
            options={(payload?.filters.owners ?? []).map((item) => ({
              label: item.name || item.email || item.id,
              value: item.id,
            }))}
          />
          <Select
            label={t("common.source")}
            value={filters.source}
            onChange={(value) => setFilters((current) => ({ ...current, source: value }))}
            options={(payload?.filters.sources ?? []).map((source) => ({
              label: source,
              value: source,
            }))}
          />
          <Select
            label={t("common.tags")}
            value={filters.tag}
            onChange={(value) => setFilters((current) => ({ ...current, tag: value }))}
            options={[
              ...(payload?.filters.leadTags ?? []).map((item) => ({
                label: `Lead: ${item.tag}`,
                value: item.tag,
              })),
              ...(payload?.filters.contactTags ?? []).map((item) => ({
                label: `Contact: ${item.tag}`,
                value: item.tag,
              })),
              ...(payload?.filters.activityTags ?? []).map((item) => ({
                label: `Activity: ${item.tag}`,
                value: item.tag,
              })),
            ]}
          />
          <div className="flex flex-wrap items-end gap-2">
            <button className="rounded-2xl bg-slate-950 px-4 py-2 text-sm text-white" type="submit">
              {t("common.search")}
            </button>
            <button
              className="rounded-2xl border px-4 py-2 text-sm"
              type="button"
              onClick={() => {
                const fresh = defaultFilters();
                setFilters(fresh);
                setTimeout(() => void loadAll(), 50);
              }}
            >
              {t("common.clear")}
            </button>
            <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-700">
              <input
                checked={comparePeriod}
                type="checkbox"
                className="rounded border-surface-border"
                onChange={(e) => {
                  setComparePeriod(e.target.checked);
                  setTimeout(() => void loadAll(), 0);
                }}
              />
              {t("dashboard.compare_period")}
            </label>
          </div>
        </form>
      </section>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {loading ? <DashboardSkeleton /> : null}
      {!loading && payload ? (
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-6 [@media(min-width:1800px)]:grid-cols-12">
          {payload.widgets.map((widget) => (
            <WidgetCard
              key={widget.id}
              widget={widget}
              onDrilldown={drilldown}
              onEdit={() => setModal({ mode: "edit", widget })}
              onRemove={() => void removeWidget(widget)}
            />
          ))}
        </section>
      ) : null}
      <section className="rounded-[24px] border border-surface-border bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold">{t("dashboard.future_sources")}</h3>
            <p className="text-sm text-slate-500">{t("dashboard.future_sources_description")}</p>
          </div>
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            {t("dashboard.bi_hub_ready")}
          </span>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3 [@media(min-width:1800px)]:grid-cols-5">
          {externalDatasets.map((dataset) => (
            <div
              className="min-w-0 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4"
              key={dataset.key}
            >
              <div className="truncate text-sm font-semibold text-slate-900">
                {translateDatasetLabel(dataset)}
              </div>
              <p className="mt-1 min-h-10 text-xs text-slate-500">
                {translateDatasetDescription(dataset)}
              </p>
              <span className="mt-3 inline-block rounded-full bg-white px-2 py-1 text-xs font-medium text-slate-500">
                {t("dashboard.coming_soon")}
              </span>
            </div>
          ))}
        </div>
      </section>
      {modal ? (
        <WidgetModal
          datasets={widgetDatasets}
          widget={modal.widget}
          onClose={() => setModal(null)}
          onSubmit={submitWidget}
        />
      ) : null}
    </div>
  );
}

function WidgetCard(props: {
  onDrilldown: (widget: DashboardWidget, row?: Record<string, unknown>) => void;
  onEdit: () => void;
  onRemove: () => void;
  widget: DashboardWidget;
}) {
  const cols = Math.min(12, Math.max(2, props.widget.size?.cols ?? 3));
  const spanClass = widgetSpanClass(cols);
  return (
    <article className={`min-w-0 rounded-[22px] border border-surface-border bg-white p-4 shadow-sm ${spanClass}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <button
          className="min-w-0 flex-1 text-left"
          type="button"
          onClick={() => props.onDrilldown(props.widget)}
        >
          <h3 className="truncate font-semibold text-slate-950">{translateWidgetTitle(props.widget)}</h3>
          <p className="truncate text-xs text-slate-500">
            {translateDatasetLabel({
              key: props.widget.datasetKey,
              label: props.widget.datasetKey,
            })}{" "}
            · {translateMetricLabel({ key: props.widget.metricKey, label: props.widget.metricKey })}
          </p>
        </button>
        <div className="flex flex-wrap justify-end gap-2 text-xs">
          <button
            className="text-slate-500"
            type="button"
            onClick={() => exportWidgetCsv(props.widget)}
          >
            {t("common.export_csv")}
          </button>
          <button className="text-slate-500" type="button" onClick={props.onEdit}>
            {t("common.edit")}
          </button>
          <button className="text-red-600" type="button" onClick={props.onRemove}>
            {t("common.delete")}
          </button>
        </div>
      </div>
      <WidgetBody widget={props.widget} onDrilldown={props.onDrilldown} />
    </article>
  );
}

function widgetSpanClass(cols: number) {
  if (cols >= 12) return "xl:col-span-6 [@media(min-width:1800px)]:col-span-12";
  if (cols >= 6) return "xl:col-span-3 [@media(min-width:1800px)]:col-span-6";
  return "xl:col-span-2 [@media(min-width:1800px)]:col-span-3";
}

function WidgetBody(props: {
  onDrilldown: (widget: DashboardWidget, row?: Record<string, unknown>) => void;
  widget: DashboardWidget;
}) {
  const rows = localizeRows(props.widget.data?.rows ?? []);
  if (props.widget.type === "kpi")
    return (
      <button
        className="block min-w-0 w-full text-left"
        type="button"
        onClick={() => props.onDrilldown(props.widget)}
      >
        <div className="break-words text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
          {formatValue(rows[0]?.value, props.widget.metricKey)}
        </div>
        <div className="mt-1 text-sm text-slate-500">{t("dashboard.click_to_explore")}</div>
        {comparisonDelta(props.widget, rows[0])}
      </button>
    );
  if (!rows.length)
    return (
      <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-500">
        {t("dashboard.empty_widget")}
      </div>
    );
  if (props.widget.type === "table")
    return (
      <div className="max-h-72 overflow-auto">
        <table className="min-w-full text-sm">
          <tbody>
            {rows.map((row, index) => (
              <tr className="border-t" key={index}>
                <td className="py-2 text-slate-600">{String(row.label ?? row.owner ?? "-")}</td>
                <td className="py-2 text-right font-semibold">
                  {formatValue(row.value, props.widget.metricKey)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  if (props.widget.type === "line_chart")
    return (
      <ChartWrap>
        <LineChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="label" />
          <YAxis />
          <Tooltip />
          <Line dataKey="value" stroke="#2563eb" strokeWidth={2} />
        </LineChart>
      </ChartWrap>
    );
  if (props.widget.type === "bar_chart")
    return (
      <ChartWrap>
        <BarChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="label" />
          <YAxis />
          <Tooltip />
          <Bar
            dataKey="value"
            fill="#0f172a"
            onClick={(row) =>
              props.onDrilldown(props.widget, row as unknown as Record<string, unknown>)
            }
          />
        </BarChart>
      </ChartWrap>
    );
  return (
    <ChartWrap>
      <PieChart>
        <Pie
          data={rows}
          dataKey="value"
          nameKey="label"
          outerRadius={90}
          onClick={(row) =>
            props.onDrilldown(props.widget, row as unknown as Record<string, unknown>)
          }
        >
          {rows.map((_, index) => (
            <Cell fill={colors[index % colors.length]} key={index} />
          ))}
        </Pie>
        <Tooltip />
        <Legend />
      </PieChart>
    </ChartWrap>
  );
}
function ChartWrap(props: { children: ReactElement }) {
  return (
    <div className="h-72 min-w-0 overflow-hidden">
      <ResponsiveContainer height="100%" minWidth={0} width="100%">
        {props.children}
      </ResponsiveContainer>
    </div>
  );
}
function WidgetModal(props: {
  datasets: AnalyticsDataset[];
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  widget?: DashboardWidget;
}) {
  const [datasetKey, setDatasetKey] = useState(
    props.widget?.datasetKey ?? props.datasets[0]?.key ?? "",
  );
  const metrics = props.datasets.find((dataset) => dataset.key === datasetKey)?.metrics ?? [];
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4">
      <section className="w-full max-w-2xl rounded-[24px] bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-semibold">
            {props.widget ? t("dashboard.edit_widget") : t("dashboard.add_widget")}
          </h2>
          <button
            className="rounded-lg border px-3 py-1 text-sm"
            type="button"
            onClick={props.onClose}
          >
            {t("common.close")}
          </button>
        </div>
        <form className="grid gap-4 md:grid-cols-2" onSubmit={props.onSubmit}>
          <Input
            defaultValue={props.widget ? translateWidgetTitle(props.widget) : ""}
            label={t("common.title")}
            name="title"
            required
          />
          <Select
            defaultValue={props.widget?.type ?? "kpi"}
            label={t("dashboard.widget_type")}
            name="type"
            options={["kpi", "line_chart", "bar_chart", "donut_chart", "table"].map((value) => ({
              label: translateWidgetType(value),
              value,
            }))}
          />
          <Select
            label={t("dashboard.dataset")}
            name="datasetKey"
            value={datasetKey}
            onChange={setDatasetKey}
            options={props.datasets.map((dataset) => ({
              label: translateDatasetLabel(dataset),
              value: dataset.key,
            }))}
          />
          <Select
            defaultValue={props.widget?.metricKey}
            label={t("dashboard.metric")}
            name="metricKey"
            options={metrics.map((metric) => ({
              label: translateMetricLabel(metric),
              value: metric.key,
            }))}
          />
          <Select
            defaultValue={String(props.widget?.size?.cols ?? 3)}
            label={t("dashboard.size")}
            name="cols"
            options={[
              { label: t("dashboard.size_small"), value: "3" },
              { label: t("dashboard.size_medium"), value: "6" },
              { label: t("dashboard.size_large"), value: "12" },
            ]}
          />
          <div className="md:col-span-2">
            <button className="rounded-xl bg-slate-950 px-4 py-2 text-sm text-white" type="submit">
              {t("common.save")}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
function Select(props: {
  defaultValue?: string;
  label: string;
  name?: string;
  onChange?: (value: string) => void;
  options: Array<{ label: string; value: string }>;
  value?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-slate-700">{props.label}</span>
      <select
        className="mt-1 w-full rounded-xl border border-surface-border bg-white px-3 py-2"
        defaultValue={props.defaultValue}
        name={props.name}
        value={props.value}
        onChange={(event) => props.onChange?.(event.target.value)}
      >
        <option value="">{t("common.all")}</option>
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
function DateInput(props: { label: string; onChange: (value: string) => void; value: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-slate-700">{props.label}</span>
      <input
        className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2"
        type="date"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  );
}
function Input(props: { defaultValue?: string; label: string; name: string; required?: boolean }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-slate-700">{props.label}</span>
      <input
        className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2"
        defaultValue={props.defaultValue ?? ""}
        name={props.name}
        required={props.required}
      />
    </label>
  );
}
function Banner(props: { children: string; tone?: "danger" }) {
  return (
    <div
      className={`rounded-xl border p-4 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
    >
      {props.children}
    </div>
  );
}
function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, index) => (
        <div className="h-32 animate-pulse rounded-[22px] bg-slate-100" key={index} />
      ))}
    </div>
  );
}
function defaultFilters() {
  const to = new Date();
  const from = new Date();
  from.setDate(to.getDate() - 30);
  return {
    from: toInputDate(from),
    ownerMembershipId: "",
    pipelineId: "",
    source: "",
    tag: "",
    teamId: "",
    to: toInputDate(to),
  };
}
function dashboardQuery(filters: ReturnType<typeof defaultFilters>, comparePeriod?: boolean) {
  const query = new URLSearchParams();
  if (filters.from) query.set("from", new Date(`${filters.from}T00:00:00`).toISOString());
  if (filters.to) query.set("to", new Date(`${filters.to}T23:59:59`).toISOString());
  if (comparePeriod) query.set("comparePeriod", "true");
  for (const key of ["pipelineId", "ownerMembershipId", "source", "tag", "teamId"] as const)
    if (filters[key]) query.set(key, filters[key]);
  return query.toString();
}
function toInputDate(date: Date) {
  return date.toISOString().slice(0, 10);
}
function stringValue(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}
function translateDatasetLabel(dataset: Pick<AnalyticsDataset, "key" | "label">) {
  return translateKnown(`analytics.dataset.${dataset.key}`, dataset.label);
}
function translateDatasetDescription(dataset: Pick<AnalyticsDataset, "description" | "key">) {
  return translateKnown(`analytics.dataset.${dataset.key}.description`, dataset.description);
}
function translateMetricLabel(metric: Pick<AnalyticsMetric, "key" | "label">) {
  return translateKnown(`analytics.metric.${metric.key}`, metric.label);
}
function translateWidgetType(type: string) {
  return translateKnown(`dashboard.widget_type.${type}`, type);
}
function translateWidgetTitle(widget: DashboardWidget) {
  return defaultWidgetTitles[widget.metricKey] === widget.title
    ? translateKnown(`analytics.metric.${widget.metricKey}`, widget.title)
    : widget.title;
}
function localizeRows(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return rows.map((row) => ({ ...row, label: translateRowLabel(row.label) }));
}
function translateRowLabel(label: unknown) {
  return typeof label === "string"
    ? translateKnown(`analytics.label.${label.toLowerCase().replace(/\s+/g, "_")}`, label)
    : label;
}
function translateKnown(key: string, fallback: string) {
  const translated = t(key);
  return translated === key ? fallback : translated;
}
function formatValue(value: unknown, metricKey: string) {
  const number = Number(value ?? 0);
  if (metricKey.includes("rate")) return `${(number * 100).toFixed(1)}%`;
  if (metricKey.includes("revenue") || metricKey.includes("value") || metricKey.includes("ticket"))
    return new Intl.NumberFormat(undefined, { currency: "BRL", style: "currency" }).format(number);
  return new Intl.NumberFormat().format(number);
}

function comparisonDelta(widget: DashboardWidget, row: Record<string, unknown> | undefined) {
  const comparison = widget.data?.meta?.comparison as
    | { rows?: Array<Record<string, unknown>> }
    | undefined;
  if (!comparison?.rows?.[0]) return null;
  const curr = Number(row?.value ?? 0);
  const prev = Number(comparison.rows[0]?.value ?? 0);
  const delta = curr - prev;
  const pct = prev ? ((delta / prev) * 100).toFixed(1) : "-";
  const isUp = delta >= 0;
  return (
    <div className="mt-2 flex items-center gap-2 text-xs">
      <span className="text-slate-400">
        {t("dashboard.previous_period")}: {formatValue(prev, widget.metricKey)}
      </span>
      <span className={isUp ? "text-emerald-600" : "text-red-600"}>
        {isUp ? "▲" : "▼"} {pct}%
      </span>
    </div>
  );
}
function drilldown(widget: DashboardWidget, row?: Record<string, unknown>) {
  const target = widget.metricKey.includes("activities")
    ? "activities"
    : widget.metricKey.includes("contacts") || widget.metricKey.includes("organizations")
      ? "contacts"
      : "pipeline";
  localStorage.setItem(pageStorageKey, target);
  const drilldownPayload: Record<string, unknown> = { metric: widget.metricKey, target };
  if (widget.datasetKey) drilldownPayload.datasetKey = widget.datasetKey;
  if (row?.label) drilldownPayload.label = row.label;
  if (row?.source) drilldownPayload.source = row.source;
  if (row?.status) drilldownPayload.status = row.status;
  if (row?.owner) drilldownPayload.owner = row.owner;
  localStorage.setItem("scalyns.crm.dashboard.drilldown", JSON.stringify(drilldownPayload));
  window.location.reload();
}

function exportWidgetCsv(widget: DashboardWidget) {
  const rows = widget.data?.rows ?? [];
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]!);
  const csv = toCsv([headers, ...rows.map((row) => headers.map((header) => row[header]))]);
  downloadText(`\uFEFF${csv}`, `${widget.metricKey}.csv`, "text/csv;charset=utf-8");
}

function downloadText(text: string, filename: string, type: string) {
  const blob = new Blob([text], { type });
  downloadBlob(blob, filename);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function toCsv(rows: unknown[][]) {
  return rows.map((row) => row.map(csvEscape).join(",")).join("\n");
}

function csvEscape(value: unknown) {
  const str = String(value ?? "");
  return str.includes(",") || str.includes('"') || str.includes("\n") ? `"${str.replace(/"/g, '""')}"` : str;
}
function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "error" in payload)
    return String((payload as { error?: unknown }).error);
  return t("error.request_failed");
}

const defaultWidgetTitles: Record<string, string> = {
  activities_by_status: "Activities by status",
  average_ticket: "Average ticket",
  contacts_created: "Contacts created",
  conversion_rate: "Conversion rate",
  leads_by_source: "Leads by source",
  leads_by_stage: "Leads by stage",
  leads_created_over_time: "Leads created over time",
  lost_leads: "Lost leads",
  open_pipeline_value: "Open pipeline value",
  organizations_created: "Organizations created",
  overdue_activities: "Overdue activities",
  total_leads: "Total leads",
  won_leads: "Won leads",
  won_revenue: "Won revenue",
};
