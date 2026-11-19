import { fetchJson, getLocale } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { useEffect, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import type { DashboardReport, ReportTemplateKey } from "./types";

const templates: Array<{ key: ReportTemplateKey; label: [string, string] }> = [
  { key: "executive", label: ["Executive summary", "Resumo executivo"] },
  { key: "sales", label: ["Sales and conversion", "Vendas e conversão"] },
  { key: "origins", label: ["Origins and acquisition", "Origens e aquisição"] },
  { key: "team", label: ["Team performance", "Desempenho da equipe"] },
  { key: "operations", label: ["Operations and productivity", "Operação e produtividade"] },
  { key: "marketing", label: ["Marketing", "Marketing"] },
];

export function ReportsModal(props: { filterQuery: string; onClose: () => void; open: boolean; workspaceId: string }) {
  const [template, setTemplate] = useState<ReportTemplateKey>("executive");
  const [report, setReport] = useState<DashboardReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState<"" | "pdf" | "xlsx">("");
  const locale = getLocale() === "pt-BR" ? "pt" : "en";

  useEffect(() => {
    if (!props.open) return;
    void loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open, template, props.filterQuery]);

  async function loadPreview() {
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson(`/dashboard/reports/${template}/preview?${props.filterQuery}&locale=${locale}`);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorMessage(payload));
      setReport(payload as DashboardReport);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not build the report preview.", "Não foi possível gerar a prévia do relatório."));
    } finally {
      setLoading(false);
    }
  }

  async function download(format: "pdf" | "xlsx") {
    setDownloading(format);
    setError("");
    try {
      const response = await fetchJson(`/dashboard/reports/${template}/${format}?${props.filterQuery}&locale=${locale}`);
      if (!response.ok) throw new Error(errorMessage(await response.json().catch(() => ({}))));
      downloadBlob(await response.blob(), `scalyns-${template}-${new Date().toISOString().slice(0, 10)}.${format}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not export the report.", "Não foi possível exportar o relatório."));
    } finally {
      setDownloading("");
    }
  }

  return (
    <Overlay footer={null} onClose={props.onClose} open={props.open} size="lg" title={text("Generate report", "Gerar relatório")}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {templates.map((item) => (
            <button className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${template === item.key ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`} key={item.key} type="button" onClick={() => setTemplate(item.key)}>
              {text(item.label[0], item.label[1])}
            </button>
          ))}
        </div>
        {error ? <div className="rounded-xl border border-red-200 bg-danger-soft p-3 text-sm text-danger">{error}</div> : null}
        {loading ? (
          <div className="flex items-center justify-center py-16 text-sm text-text-muted">{text("Building report...", "Gerando relatório...")}</div>
        ) : report ? (
          <div className="max-h-[60vh] space-y-4 overflow-auto pr-1">
            <div className="rounded-xl border border-surface-border bg-surface-canvas p-4">
              <div className="text-sm font-semibold text-text-primary">{report.title}</div>
              <div className="mt-1 text-xs text-text-muted">{report.workspaceName} · {report.periodLabel}</div>
              {report.filters.length ? <div className="mt-1 text-[11px] text-text-subtle">{report.filters.map((filter) => `${filter.label}: ${filter.value}`).join(" · ")}</div> : null}
            </div>
            {report.sections.map((section) => (
              <section className="rounded-xl border border-surface-border bg-surface-panel p-4" key={section.id}>
                <h3 className="text-sm font-semibold text-text-primary">{section.title}</h3>
                {section.type === "kpis" ? (
                  <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
                    {(section.kpis ?? []).map((kpi) => (
                      <div className="rounded-lg border border-surface-border bg-surface-canvas px-3 py-2" key={kpi.key}>
                        <div className="text-[10px] text-text-muted">{kpi.label}</div>
                        <div className="text-lg font-semibold text-text-primary">{formatMetric(kpi.value, kpi.format)}</div>
                        {kpi.previous !== undefined && kpi.deltaPct !== undefined ? <div className={`text-[10px] ${kpi.deltaPct >= 0 ? "text-success" : "text-danger"}`}>{kpi.deltaPct >= 0 ? "▲" : "▼"} {Math.abs(kpi.deltaPct).toFixed(1)}% {text("vs previous", "vs anterior")}</div> : null}
                      </div>
                    ))}
                  </div>
                ) : section.rows?.length ? (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-[10px] uppercase tracking-wide text-text-muted">
                        <tr>{(section.columns ?? []).map((column) => <th className="py-1.5 pr-3 font-semibold" key={column.key}>{column.label}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-surface-border">
                        {section.rows.slice(0, 8).map((row, index) => (
                          <tr key={index}>{(section.columns ?? []).map((column) => <td className="py-1.5 pr-3 text-text-primary" key={column.key}>{formatCell(row[column.key], column.format)}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                    {section.rows.length > 8 ? <p className="mt-2 text-[11px] text-text-subtle">+{section.rows.length - 8} {text("more rows in the file", "linhas adicionais no arquivo")}</p> : null}
                  </div>
                ) : <p className="mt-2 text-xs text-text-muted">{text("No data for this section.", "Sem dados para esta seção.")}</p>}
              </section>
            ))}
            {report.attention.length ? (
              <section className="rounded-xl border border-amber-200 bg-warning-soft p-4">
                <h3 className="text-sm font-semibold text-warning">{text("Points of attention", "Pontos de atenção")}</h3>
                <ul className="mt-2 space-y-1.5">
                  {report.attention.map((item) => <li className="text-xs text-warning" key={item.key}>{item.label}: <span className="font-semibold">{item.value}</span></li>)}
                </ul>
              </section>
            ) : null}
            {report.definitions.length ? (
              <details className="rounded-xl border border-surface-border bg-surface-panel p-4">
                <summary className="cursor-pointer text-sm font-semibold text-text-primary">{text("Metric definitions", "Definições das métricas")}</summary>
                <ul className="mt-2 space-y-1.5">
                  {report.definitions.map((definition) => <li className="text-xs text-text-muted" key={definition.label}><span className="font-medium text-text-primary">{definition.label}:</span> {definition.text}</li>)}
                </ul>
              </details>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-border pt-3">
          <p className="text-[11px] text-text-subtle">{text("PDF for presentations, Excel with detailed sheets for analysis.", "PDF para apresentações, Excel com abas detalhadas para análise.")}</p>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm font-medium text-text-primary disabled:opacity-50" disabled={!report || Boolean(downloading)} type="button" onClick={() => void download("xlsx")}>{downloading === "xlsx" ? text("Exporting...", "Exportando...") : text("Download Excel", "Baixar Excel")}</button>
            <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!report || Boolean(downloading)} type="button" onClick={() => void download("pdf")}>{downloading === "pdf" ? text("Exporting...", "Exportando...") : text("Download PDF", "Baixar PDF")}</button>
          </div>
        </div>
      </div>
    </Overlay>
  );
}


function formatMetric(value: number, format: string) {
  if (format === "percentage") return `${(value * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatCell(value: unknown, format?: string) {
  if (typeof value === "number") return format === "percentage" ? `${(value * 100).toFixed(1)}%` : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return String(value ?? "");
}

function errorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "message" in payload) return String((payload as { message?: unknown }).message);
  if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error);
  return "request_failed";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
