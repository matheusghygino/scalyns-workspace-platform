import { apiBaseUrl, fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState } from "react";

type ReportKey = "expenses" | "inventory" | "payables" | "receivables" | "revenue" | "sales_by_customer" | "sales_by_item";

interface ReportPayload {
  columns: string[];
  generatedAt: string;
  report: ReportKey;
  rows: Array<Record<string, number | string | null>>;
}

const reports: ReportKey[] = ["revenue", "receivables", "payables", "expenses", "inventory", "sales_by_customer", "sales_by_item"];

export function ReportsPage(props: { workspaceId: string }) {
  const [report, setReport] = useState<ReportKey>("revenue");
  const [from, setFrom] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [payload, setPayload] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => { void loadReport(); }, [props.workspaceId, report, from, to]);

  async function loadReport() {
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson(`/erp/reports?${queryString()}`, { workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Failed to load report");
      setPayload(result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }

  function queryString() {
    const params = new URLSearchParams({ report });
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return params.toString();
  }

  async function exportCsv() {
    const response = await fetch(`${apiBaseUrl}/erp/reports.csv?${queryString()}`, { credentials: "include", headers: { "x-workspace-id": props.workspaceId } });
    if (!response.ok) { setError(t("erp.reports.export_failed")); return; }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `erp-${report}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t("erp.reports.title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("erp.reports.description")}</p>
        </div>
        <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={exportCsv} type="button">{t("erp.reports.export_csv")}</button>
      </div>

      {error ? <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}

      <div className="flex flex-wrap items-end gap-3 rounded-panel border border-surface-border bg-white p-4 shadow-sm">
        <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.reports.report")}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" onChange={(e) => setReport(e.target.value as ReportKey)} value={report}>{reports.map((key) => <option key={key} value={key}>{t(`erp.reports.${key}`)}</option>)}</select></label>
        <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.reports.from")}</span><input className="mt-1 rounded-lg border border-surface-border px-3 py-2 text-sm" onChange={(e) => setFrom(e.target.value)} type="date" value={from} /></label>
        <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.reports.to")}</span><input className="mt-1 rounded-lg border border-surface-border px-3 py-2 text-sm" onChange={(e) => setTo(e.target.value)} type="date" value={to} /></label>
      </div>

      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : null}

      {!loading && payload ? <ReportTable payload={payload} /> : null}
    </div>
  );
}

function ReportTable(props: { payload: ReportPayload }) {
  if (props.payload.rows.length === 0) {
    return <div className="flex items-center justify-center rounded-panel border border-surface-border bg-white py-20 text-center shadow-sm"><div><h3 className="text-lg font-semibold text-slate-950">{t("erp.reports.no_data")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.reports.no_data_description")}</p></div></div>;
  }

  return <div className="overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm"><div className="border-b border-surface-border px-4 py-3 text-sm text-slate-500">{t("erp.reports.generated_at")}: {new Date(props.payload.generatedAt).toLocaleString()}</div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">{props.payload.columns.map((column) => <th className="px-4 py-3 font-medium" key={column}>{t(`erp.reports.column_${column}`)}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{props.payload.rows.map((row, index) => <tr className="hover:bg-slate-50" key={index}>{props.payload.columns.map((column) => <td className="px-4 py-3 text-slate-700" key={column}>{formatValue(row[column])}</td>)}</tr>)}</tbody></table></div></div>;
}

function formatValue(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "number") return value.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  return value;
}
