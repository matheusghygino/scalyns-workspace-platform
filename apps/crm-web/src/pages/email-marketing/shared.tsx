import { getLocale } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { ReactNode, useEffect, useRef, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { crmText as text, useCrmLocale } from "../../use-crm-locale";
import { campaignStatusLabel, type CampaignSeriesPoint } from "./types";

export function usePick() {
  useCrmLocale();
  return (pair: [string, string]) => (getLocale() === "pt-BR" ? pair[1] : pair[0]);
}

export function getApiErrorMessage(payload: unknown) {
  const row = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const base = typeof row.message === "string" ? row.message : typeof row.error === "string" ? row.error : text("Request failed", "Falha na requisição");
  const details = row.details && typeof row.details === "object" ? row.details as Record<string, unknown> : {};
  const diagnostics = Array.isArray(details.diagnostics) ? details.diagnostics : [];
  if (diagnostics.length) {
    const first = diagnostics[0] && typeof diagnostics[0] === "object" ? diagnostics[0] as Record<string, unknown> : {};
    const parts = [
      typeof first.upstreamStatus === "number" ? `HTTP ${first.upstreamStatus}` : "",
      typeof first.providerCode === "string" ? first.providerCode : "",
      typeof first.title === "string" ? first.title : "",
      typeof first.providerMessage === "string" ? first.providerMessage : "",
      typeof first.trace === "string" ? `trace ${first.trace}` : "",
      typeof first.correlationId === "string" ? `correlation ${first.correlationId}` : "",
    ].filter(Boolean);
    if (parts.length) return `${base} — ${parts.join(" · ")}`;
  }
  if (typeof details.recipients === "number" && typeof details.maxLength === "number") return `${base} (${details.recipients} destinatário(s); maior conteúdo: ${details.maxLength} caracteres)`;
  return base;
}

export function formatNumber(value: number | null | undefined) {
  return new Intl.NumberFormat(getLocale() === "pt-BR" ? "pt-BR" : "en-US").format(value ?? 0);
}

export function formatPercent(value: number | null | undefined) {
  const safe = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", { maximumFractionDigits: 1 })}%`;
}

export function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", { dateStyle: "short", timeStyle: "short" });
}

export function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDayShort(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", { day: "2-digit", month: "short" });
}

export function KpiCard(props: { hint?: string; label: string; tone?: "brand" | "danger" | "info" | "success" | "warning"; value: string }) {
  const tone = props.tone ?? "brand";
  const iconClass = tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : tone === "info" ? "text-info" : "text-brand";
  return (
    <div className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">{props.label}</span>
        <span className={`size-2 rounded-full ${tone === "success" ? "bg-success" : tone === "danger" ? "bg-danger" : tone === "warning" ? "bg-warning" : tone === "info" ? "bg-info" : "bg-brand"} ${iconClass}`} aria-hidden="true" />
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-text-primary">{props.value}</div>
      {props.hint ? <div className="mt-1 text-xs text-text-subtle">{props.hint}</div> : null}
    </div>
  );
}

export function CampaignStatusBadge(props: { status: string }) {
  const [en, pt] = campaignStatusLabel(props.status);
  const label = getLocale() === "pt-BR" ? pt : en;
  const className = props.status === "completed"
    ? "border-emerald-200 bg-success-soft text-success"
    : props.status === "sending"
      ? "border-violet-200 bg-violet-50 text-violet-700"
      : props.status === "scheduled"
        ? "border-sky-200 bg-info-soft text-info"
        : props.status === "failed"
          ? "border-red-200 bg-danger-soft text-danger"
          : props.status === "cancelled"
            ? "border-surface-border bg-surface-panel-muted text-text-muted"
            : "border-surface-border bg-surface-canvas text-text-muted";
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${className}`}>{label}</span>;
}

export function EmailPreview(props: { className?: string; height?: number; html: string; title?: string }) {
  return (
    <iframe
      className={`w-full rounded-xl border border-surface-border bg-white ${props.className ?? ""}`}
      sandbox=""
      srcDoc={props.html}
      style={{ height: props.height ?? 420 }}
      title={props.title ?? text("Email preview", "Pré-visualização do e-mail")}
    />
  );
}

export function TemplateThumb(props: { html: string }) {
  return (
    <div className="pointer-events-none relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-surface-border bg-[#f1f5f9]">
      <iframe
        className="absolute left-1/2 top-0 origin-top"
        sandbox=""
        srcDoc={props.html}
        style={{ border: 0, height: 660, transform: "translateX(-50%) scale(0.58)", width: 600 }}
        tabIndex={-1}
        title={text("Template preview", "Pré-visualização do modelo")}
      />
    </div>
  );
}

export function PerformanceChart(props: { series: CampaignSeriesPoint[]; visibleMetrics: Array<"sent" | "delivered" | "opened" | "clicked" | "bounced" | "failed"> }) {
  const l = (pair: [string, string]) => (getLocale() === "pt-BR" ? pair[1] : pair[0]);
  const colors: Record<string, string> = { sent: "#64748b", delivered: "#0ea5e9", opened: "#8062e8", clicked: "#00b989", bounced: "#f59e0b", failed: "#ef4444" };
  const labels: Record<string, [string, string]> = { sent: ["Sent", "Enviados"], delivered: ["Delivered", "Entregues"], opened: ["Opened", "Aberturas"], clicked: ["Clicked", "Cliques"], bounced: ["Bounced", "Bounces"], failed: ["Failed", "Falhas"] };
  if (props.series.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-surface-border text-sm text-text-muted">
        {text("No performance data for this period yet.", "Ainda não há dados de desempenho neste período.")}
      </div>
    );
  }
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer height="100%" width="100%">
        <LineChart data={props.series} margin={{ bottom: 0, left: -8, right: 8, top: 8 }}>
          <CartesianGrid stroke="var(--scalyns-surface-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis axisLine={false} dataKey="date" fontSize={11} stroke="var(--scalyns-text-subtle)" tickFormatter={formatDayShort} tickLine={false} />
          <YAxis allowDecimals={false} axisLine={false} fontSize={11} stroke="var(--scalyns-text-subtle)" tickLine={false} width={40} />
          <Tooltip
            contentStyle={{ background: "var(--scalyns-surface-panel)", border: "1px solid var(--scalyns-surface-border)", borderRadius: 12, color: "var(--scalyns-text-primary)", fontSize: 12 }}
            labelFormatter={(value) => formatDayShort(String(value))}
          />
          <Legend formatter={(value) => <span className="text-xs text-text-muted">{labels[String(value)] ? l(labels[String(value)] ?? [String(value), String(value)]) : String(value)}</span>} iconType="circle" iconSize={8} />
          {props.visibleMetrics.map((metric) => (
            <Line dataKey={metric} dot={false} key={metric} name={l(labels[metric] ?? [metric, metric])} stroke={colors[metric]} strokeWidth={2.2} type="monotone" />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface MenuAction {
  danger?: boolean;
  disabled?: boolean;
  label: string;
  onSelect: () => void;
}

export function ActionMenu(props: { actions: MenuAction[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);
  if (!props.actions.length) return null;
  return (
    <div className="relative" ref={ref}>
      <button
        aria-label={props.label ?? text("Campaign actions", "Ações da campanha")}
        aria-haspopup="menu"
        className="rounded-lg border border-transparent p-1.5 text-text-muted transition hover:border-surface-border hover:bg-surface-panel-muted hover:text-text-primary"
        type="button"
        onClick={() => setOpen((value) => !value)}
      >
        <svg className="size-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {open ? (
        <div className="absolute right-0 z-40 mt-1 w-52 overflow-hidden rounded-xl border border-surface-border bg-surface-panel py-1 shadow-overlay" role="menu">
          {props.actions.map((action) => (
            <button
              className={`block w-full px-3 py-2 text-left text-sm transition disabled:opacity-40 ${action.danger ? "text-danger hover:bg-surface-panel-muted" : "text-text-primary hover:bg-surface-panel-muted"}`}
              disabled={action.disabled}
              key={action.label}
              role="menuitem"
              type="button"
              onClick={() => { setOpen(false); action.onSelect(); }}
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ConfirmDialog(props: { busy?: boolean; confirmLabel: string; description: ReactNode; onClose: () => void; onConfirm: () => void; open: boolean; title: string; tone?: "danger" | "primary" }) {
  return (
    <Overlay footer={(
      <div className="flex justify-end gap-2">
        <button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary" disabled={props.busy} type="button" onClick={props.onClose}>{text("Cancel", "Cancelar")}</button>
        <button
          className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${props.tone === "danger" ? "bg-danger" : "bg-action hover:bg-action-hover"}`}
          disabled={props.busy}
          type="button"
          onClick={props.onConfirm}
        >
          {props.busy ? text("Working...", "Processando...") : props.confirmLabel}
        </button>
      </div>
    )} onClose={props.onClose} open={props.open} size="sm" title={props.title}>
      <div className="text-sm leading-6 text-text-muted">{props.description}</div>
    </Overlay>
  );
}

export function EmptyPanel(props: { action?: ReactNode; description: string; title: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-surface-border bg-surface-panel p-8 text-center">
      <p className="text-sm font-semibold text-text-primary">{props.title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-text-muted">{props.description}</p>
      {props.action ? <div className="mt-4 flex justify-center">{props.action}</div> : null}
    </div>
  );
}

export function SectionCard(props: { actions?: ReactNode; children: ReactNode; className?: string; description?: string; title?: string }) {
  return (
    <section className={`rounded-2xl border border-surface-border bg-surface-panel p-5 shadow-sm ${props.className ?? ""}`}>
      {props.title || props.actions ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {props.title ? <h3 className="text-sm font-semibold text-text-primary">{props.title}</h3> : null}
            {props.description ? <p className="mt-1 text-xs text-text-muted">{props.description}</p> : null}
          </div>
          {props.actions}
        </div>
      ) : null}
      <div className={props.title || props.actions ? "mt-4" : ""}>{props.children}</div>
    </section>
  );
}

export function StatusDot(props: { tone: "danger" | "info" | "muted" | "success" | "warning" }) {
  const cls = props.tone === "success" ? "bg-success" : props.tone === "danger" ? "bg-danger" : props.tone === "warning" ? "bg-warning" : props.tone === "info" ? "bg-info" : "bg-text-subtle";
  return <span className={`inline-block size-2 rounded-full ${cls}`} aria-hidden="true" />;
}
