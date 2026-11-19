import { t } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { FormEvent, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { crmText as text } from "../../use-crm-locale";
import type { AnalyticsDataset, DashboardWidget, WidgetType } from "./types";

const chartColors = ["#2563eb", "#16a34a", "#f59e0b", "#7c3aed", "#dc2626", "#0891b2", "#64748b"];

export function metricFormat(datasets: AnalyticsDataset[], widget: Pick<DashboardWidget, "datasetKey" | "metricKey">): "currency" | "decimal" | "number" | "percentage" {
  const metric = datasets.find((dataset) => dataset.key === widget.datasetKey)?.metrics.find((item) => item.key === widget.metricKey);
  return metric?.format ?? "number";
}

export function translateMetricLabel(label: string) {
  const translated = t(`analytics.metric.${label}`);
  return translated === `analytics.metric.${label}` ? label : translated;
}

export function WidgetCard(props: {
  dragging: boolean;
  editMode: boolean;
  format: "currency" | "decimal" | "number" | "percentage";
  onData: () => void;
  onDragEnd: () => void;
  onDragStart: () => void;
  onDrop: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onResize: (cols: number) => void;
  widget: DashboardWidget;
}) {
  const widget = props.widget;
  const rows = widget.data?.rows ?? [];
  const canEdit = props.editMode;
  return (
    <article
      className={`min-w-0 rounded-2xl border bg-surface-panel p-4 shadow-sm transition ${props.dragging ? "border-brand opacity-60" : "border-surface-border"}`}
      draggable={canEdit}
      data-testid={`dashboard-widget-${widget.metricKey}`}
      data-status={String(widget.data?.meta.status ?? "ready")}
      onDragEnd={props.onDragEnd}
      onDragOver={(event) => { if (canEdit) event.preventDefault(); }}
      onDragStart={props.onDragStart}
      onDrop={(event) => { if (canEdit) { event.preventDefault(); props.onDrop(); } }}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <button className="min-w-0 flex-1 text-left" type="button" onClick={props.onData}>
          <h3 className="truncate text-sm font-semibold text-text-primary">{widget.title}</h3>
          <p className="truncate text-[11px] text-text-muted">{translateMetricLabel(widget.metricKey)}</p>
        </button>
        <div className="flex flex-wrap items-center justify-end gap-1.5 text-[11px]">
          {canEdit ? (
            <>
              <select className="rounded-lg border border-surface-border bg-surface-panel px-1.5 py-1 text-[11px]" value={String(widget.size?.cols ?? 3)} onChange={(event) => props.onResize(Number(event.target.value))}>
                <option value="3">{text("Small", "Pequeno")}</option>
                <option value="4">{text("Medium", "Médio")}</option>
                <option value="6">{text("Wide", "Largo")}</option>
                <option value="12">{text("Full", "Total")}</option>
              </select>
              <button className="rounded-lg border border-surface-border px-2 py-1 text-text-muted hover:text-text-primary" type="button" onClick={props.onEdit}>{text("Edit", "Editar")}</button>
              <button className="rounded-lg border border-danger px-2 py-1 text-danger" type="button" onClick={props.onRemove}>{text("Remove", "Remover")}</button>
              <span className="cursor-grab rounded-lg border border-surface-border px-2 py-1 text-text-subtle" title={text("Drag to reorder", "Arraste para reordenar")}>⠿</span>
            </>
          ) : (
            <button className="rounded-lg border border-surface-border px-2 py-1 text-text-muted hover:text-text-primary" type="button" onClick={props.onData}>{text("View data", "Ver dados")}</button>
          )}
        </div>
      </div>
      {widget.data?.meta.status === "unavailable" ? <p className="rounded-lg border border-warning-border bg-warning-soft p-4 text-xs text-text-muted">{text("This source is unavailable. Check the connection and read permissions in Integrations.", "Esta fonte está indisponível. Confira a conexão e as permissões de leitura em Integrações.")}</p> : widget.data?.meta.status === "connector_not_connected" ? <p className="rounded-lg border border-dashed border-surface-border p-4 text-xs text-text-muted">{text("Connect Google Ads in Integrations to view campaign performance.", "Conecte o Google Ads em Integrações para visualizar o desempenho das campanhas.")}</p> : widget.type === "kpi" ? <KpiBody format={props.format} rows={rows} widget={widget} /> : <ChartBody format={props.format} rows={rows} type={widget.type} onData={props.onData} />}
    </article>
  );
}

function KpiBody(props: { format: string; rows: Array<Record<string, unknown>>; widget: DashboardWidget }) {
  const rows = props.rows.length ? props.rows : [{ value: 0 }];
  const comparisonRows = ((props.widget.data?.meta.comparison as { rows?: Array<Record<string, unknown>> } | undefined)?.rows ?? []);
  return (
    <button className="block w-full text-left" type="button" onClick={() => undefined}>
      {rows.slice(0, 3).map((row, index) => {
        const currency = typeof row.currency === "string" ? row.currency : typeof row.label === "string" && /^[A-Z]{3}$/.test(row.label) ? row.label : undefined;
        const previous = comparisonRows.find((candidate) => candidate.label === row.label);
        return (
          <div className={index > 0 ? "mt-2" : ""} key={`${String(row.label ?? "value")}-${index}`}>
            <div className="break-words text-2xl font-semibold tracking-tight text-text-primary">
              {row.value === null ? "—" : formatValue(Number(row.value ?? 0), props.format, currency)}
            </div>
            {currency ? <div className="text-[10px] uppercase tracking-wide text-text-subtle">{currency}</div> : null}
            {row.eligible_customers !== undefined ? <p className="mt-1 text-[11px] text-text-muted">{String(row.eligible_customers)} {text("customers with 30-day observation", "clientes com 30 dias de observação")}</p> : null}
            {previous ? <Delta current={Number(row.value ?? 0)} format={props.format} previous={Number(previous.value ?? 0)} /> : null}
          </div>
        );
      })}
      {rows.length > 3 ? <div className="mt-1 text-[11px] text-text-subtle">+{rows.length - 3} {text("currencies", "moedas")}</div> : null}
    </button>
  );
}

function Delta(props: { current: number; format: string; previous: number }) {
  if (!props.previous) return <div className="mt-1 text-[11px] text-text-subtle">{text("Previous period had no data", "Período anterior sem dados")}</div>;
  const change = ((props.current - props.previous) / props.previous) * 100;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className="text-text-subtle">{text("Previous", "Anterior")}: {formatValue(props.previous, props.format)}</span>
      <span className={change >= 0 ? "font-semibold text-success" : "font-semibold text-danger"}>{change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(1)}%</span>
    </div>
  );
}

function ChartBody(props: { format: string; onData: () => void; rows: Array<Record<string, unknown>>; type: WidgetType }) {
  const rows: Array<Record<string, unknown>> = props.rows.map((row) => ({ ...row, label: chartLabel(String(row.label ?? "—")) }));
  const multiple = rows.some((row) => row.series !== undefined || row.status !== undefined) || new Set(rows.map((row) => row.currency).filter(Boolean)).size > 1;
  const keys = multiple ? [...new Set(rows.map((row) => String(row.series ?? row.status ?? row.currency ?? "value")))] : ["value"];
  const grouped = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const label = String(row.label);
    const current = grouped.get(label) ?? { label };
    const key = multiple ? String(row.series ?? row.status ?? row.currency ?? "value") : "value";
    current[key] = row.value === null ? null : Number(current[key] ?? 0) + Number(row.value ?? 0);
    grouped.set(label, current);
  }
  const chartRows = multiple ? [...grouped.values()] : rows;
  if (!rows.length) {
    return <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-surface-border text-xs text-text-muted">{text("No data for this period.", "Sem dados para este período.")}</div>;
  }
  if (props.type === "table") {
    return (
      <div className="max-h-72 overflow-auto">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-surface-border">
            {rows.slice(0, 25).map((row, index) => (
              <tr key={index}>
                <td className="py-2 pr-3 text-text-muted">{String(row.owner ?? row.source ?? row.label ?? "-")}{row.customer ? <span className="mt-1 block text-xs">{String(row.customer)}</span> : null}</td>
                <td className="py-2 text-right font-semibold text-text-primary">{row.scheduled_at ? new Date(String(row.scheduled_at)).toLocaleString() : row.value === null ? "—" : formatValue(Number(row.value ?? 0), props.format, typeof row.currency === "string" ? row.currency : undefined)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (props.type === "line_chart") {
    return (
      <ChartWrap>
        <LineChart data={chartRows}>
          <CartesianGrid stroke="var(--scalyns-surface-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis axisLine={false} dataKey="label" fontSize={10} stroke="var(--scalyns-text-subtle)" tickLine={false} />
          <YAxis allowDecimals={false} axisLine={false} fontSize={10} stroke="var(--scalyns-text-subtle)" tickLine={false} width={36} />
          <Tooltip contentStyle={tooltipStyle} />
          {multiple ? <Legend formatter={(key: string) => chartLabel(key)} /> : null}
          {keys.map((key, index) => <Line key={key} dataKey={key} name={chartLabel(key)} dot={false} stroke={chartColors[index % chartColors.length]} strokeWidth={2.2} type="monotone" />)}
        </LineChart>
      </ChartWrap>
    );
  }
  if (props.type === "bar_chart") {
    return (
      <ChartWrap>
        <BarChart data={chartRows}>
          <CartesianGrid stroke="var(--scalyns-surface-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis axisLine={false} dataKey="label" fontSize={10} stroke="var(--scalyns-text-subtle)" tickLine={false} />
          <YAxis allowDecimals={false} axisLine={false} fontSize={10} stroke="var(--scalyns-text-subtle)" tickLine={false} width={36} />
          <Tooltip contentStyle={tooltipStyle} />
          {multiple ? <Legend formatter={(key: string) => chartLabel(key)} /> : null}
          {keys.map((key, index) => <Bar key={key} fill={chartColors[index % chartColors.length]} dataKey={key} name={chartLabel(key)} onClick={props.onData} />)}
        </BarChart>
      </ChartWrap>
    );
  }
  return (
    <ChartWrap>
      <PieChart>
        <Pie data={rows} dataKey="value" nameKey="label" onClick={props.onData} outerRadius={80}>
          {rows.map((_, index) => <Cell fill={chartColors[index % chartColors.length]} key={index} />)}
        </Pie>
        <Legend formatter={(value: string) => <span className="text-[11px] text-text-muted">{String(value)}</span>} iconType="circle" iconSize={7} />
        <Tooltip contentStyle={tooltipStyle} />
      </PieChart>
    </ChartWrap>
  );
}

function chartLabel(value: string) { const labels: Record<string, [string, string]> = { won: ["Won", "Ganho"], lost: ["Lost", "Perdido"], active: ["Active", "Ativo"], recurring: ["Recurring", "Recorrente"], inactive: ["Inactive", "Inativo"], follow_up: ["Follow-up", "Em acompanhamento"], scheduled: ["Scheduled", "Agendados"], completed: ["Completed", "Realizados"], received: ["Received", "Recebidas"], first_service: ["First service", "Primeiro serviço"], value: ["Value", "Valor"] }; return labels[value] ? text(...labels[value]) : value; }

const tooltipStyle = { background: "var(--scalyns-surface-panel)", border: "1px solid var(--scalyns-surface-border)", borderRadius: 10, color: "var(--scalyns-text-primary)", fontSize: 11 };

function ChartWrap(props: { children: React.ReactElement }) {
  return <div className="h-60 min-w-0 overflow-hidden"><ResponsiveContainer height="100%" minWidth={0} width="100%">{props.children}</ResponsiveContainer></div>;
}

export function formatValue(value: number, format: string, currency?: string) {
  const locale = typeof document !== "undefined" && document.documentElement.lang === "pt-BR" ? "pt-BR" : "en-US";
  if (format === "percentage") return `${(value * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%`;
  if (format === "currency") {
    if (currency && /^[A-Z]{3}$/.test(currency)) {
      try { return new Intl.NumberFormat(locale, { currency, style: "currency" }).format(value); } catch { /* fall through */ }
    }
    return `${value.toLocaleString(locale, { maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ""}`;
  }
  if (format === "decimal") return value.toLocaleString(locale, { maximumFractionDigits: 1 });
  return value.toLocaleString(locale);
}

export function WidgetModal(props: {
  datasets: AnalyticsDataset[];
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  widget?: DashboardWidget;
}) {
  const [datasetKey, setDatasetKey] = useState(props.widget?.datasetKey ?? props.datasets[0]?.key ?? "");
  const metrics = props.datasets.find((dataset) => dataset.key === datasetKey)?.metrics ?? [];
  const [metricKey, setMetricKey] = useState(props.widget?.metricKey ?? metrics[0]?.key ?? "");
  useEffect(() => {
    if (!metrics.some((metric) => metric.key === metricKey)) setMetricKey(metrics[0]?.key ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetKey]);
  return (
    <Overlay footer={null} onClose={props.onClose} open size="md" title={props.widget ? text("Edit widget", "Editar widget") : text("Add widget", "Adicionar widget")}>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={props.onSubmit}>
        <label className="block text-xs font-medium text-text-primary md:col-span-2">
          {text("Title", "Título")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={props.widget?.title ?? ""} name="title" required />
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Visualization", "Visualização")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={props.widget?.type ?? "kpi"} name="type">
            <option value="kpi">{text("KPI card", "Cartão de KPI")}</option>
            <option value="line_chart">{text("Line chart", "Gráfico de linha")}</option>
            <option value="bar_chart">{text("Bar chart", "Gráfico de barras")}</option>
            <option value="donut_chart">{text("Donut chart", "Gráfico de rosca")}</option>
            <option value="table">{text("Table", "Tabela")}</option>
          </select>
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Size", "Tamanho")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={String(props.widget?.size?.cols ?? 3)} name="cols">
            <option value="3">{text("Small", "Pequeno")}</option>
            <option value="4">{text("Medium", "Médio")}</option>
            <option value="6">{text("Wide", "Largo")}</option>
            <option value="12">{text("Full width", "Largura total")}</option>
          </select>
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Dataset", "Conjunto de dados")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" name="datasetKey" value={datasetKey} onChange={(event) => setDatasetKey(event.target.value)}>
            {props.datasets.map((dataset) => <option key={dataset.key} value={dataset.key}>{dataset.label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Metric", "Métrica")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" name="metricKey" value={metricKey} onChange={(event) => setMetricKey(event.target.value)}>
            {metrics.map((metric) => <option key={metric.key} value={metric.key}>{metric.label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Time grouping", "Agrupamento temporal")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={String(props.widget?.config.timeGrain ?? "month")} name="timeGrain">
            <option value="day">{text("Day", "Dia")}</option>
            <option value="week">{text("Week", "Semana")}</option>
            <option value="month">{text("Month", "Mês")}</option>
          </select>
        </label>
        <div className="flex justify-end gap-2 md:col-span-2">
          <button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary" type="button" onClick={props.onClose}>{text("Cancel", "Cancelar")}</button>
          <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="submit">{text("Save widget", "Salvar widget")}</button>
        </div>
      </form>
    </Overlay>
  );
}
