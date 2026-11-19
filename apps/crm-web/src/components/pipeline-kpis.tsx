import { t } from "@scalyns/sdk";
import { useEffect, useState } from "react";
import { crmGet, errorMessage, isAbort } from "./crm-scope";

interface LeadSummary {
  leadsToday: number;
  lost: number;
  negotiation: Array<{ amount: number; currency: string }>;
  total: number;
  won: number;
}

/**
 * Commercial KPIs above the kanban. Values come from GET /pipelines/:id/summary,
 * which applies the same visibility rules and filters as the board itself.
 */
export function PipelineKpis(props: { active: boolean; pipelineId: string; query: string; refreshToken: unknown; workspaceId: string }) {
  const [summary, setSummary] = useState<LeadSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!props.active || !props.pipelineId) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams(props.query);
    params.set("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
    crmGet<LeadSummary>(`/pipelines/${props.pipelineId}/summary?${params.toString()}`, props.workspaceId, controller.signal)
      .then((data) => { setSummary(data); })
      .catch((caught: unknown) => { if (!isAbort(caught)) { setSummary(null); setError(errorMessage(caught)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [props.active, props.pipelineId, props.query, props.refreshToken, props.workspaceId]);

  if (!props.active || !props.pipelineId) return null;

  const closed = summary ? summary.won + summary.lost : 0;
  const conversion = summary && closed > 0 ? `${Math.round((summary.won / closed) * 100)}%` : "—";
  const negotiation = summary?.negotiation[0];

  return (
    <div className="space-y-2">
      {error ? <p className="text-xs text-red-600" role="alert">{error}</p> : null}
      <dl className="grid gap-3 sm:grid-cols-3">
        <KpiCard label={t("pipeline.kpi_leads_today")} loading={loading} value={summary ? String(summary.leadsToday) : "—"} />
        <KpiCard hint={t("pipeline.kpi_conversion_hint")} label={t("pipeline.kpi_conversion")} loading={loading} value={conversion} />
        <KpiCard label={t("pipeline.kpi_negotiation")} loading={loading} tone="success" value={negotiation ? formatNegotiationValue(negotiation) : "—"} />
      </dl>
    </div>
  );
}

function KpiCard(props: { hint?: string; label: string; loading: boolean; tone?: "success"; value: string }) {
  return (
    <div className="rounded-lg border border-surface-border bg-surface-panel px-4 py-3 shadow-sm">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted" title={props.hint}>{props.label}</dt>
      <dd className={`mt-1 text-xl font-semibold tabular-nums ${props.tone === "success" ? "text-success" : "text-text-primary"}`}>
        {props.loading ? <span aria-hidden="true" className="inline-block h-6 w-16 animate-pulse rounded bg-surface-panel-muted" /> : props.value}
      </dd>
      {props.loading ? <span className="sr-only">{t("common.loading")}</span> : null}
    </div>
  );
}

function formatNegotiationValue(input: { amount: number; currency: string }) {
  try {
    return new Intl.NumberFormat(undefined, { currency: input.currency, maximumFractionDigits: 0, style: "currency" }).format(input.amount);
  } catch {
    return `${input.amount} ${input.currency}`;
  }
}
