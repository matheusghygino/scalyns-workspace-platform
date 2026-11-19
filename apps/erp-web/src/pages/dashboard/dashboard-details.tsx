import type { ErpDashboardAnalytics, ErpDashboardDetails } from "@scalyns/erp-domain";
import { getLocale } from "@scalyns/sdk";
import { Alert, Badge, Button, EmptyState, LoadingState, Overlay } from "@scalyns/ui";
import { useEffect, useState } from "react";
import { erpText as text } from "../../erp-text";
import { dashboardError, dashboardRequest } from "./dashboard-api";
import { statusName, type DetailTarget } from "./dashboard-copy";
import { dashboardDate, dashboardMoney } from "./dashboard-model";

export function DashboardDetails({ target, data, onClose }: { target: DetailTarget; data: ErpDashboardAnalytics; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ErpDashboardDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const current = ["receivables", "payables", "inventory"].includes(target.kind);
  const params = new URLSearchParams({ ...data.period, currency: data.currency, kind: target.kind, page: String(page), limit: "25" });
  if (target.overdue) params.set("overdue", "true");
  if (target.recordId) params.set("recordId", target.recordId);
  if (target.stockRisk) params.set("stockRisk", target.stockRisk);
  const query = params.toString();
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setResult(null);
    void dashboardRequest<ErpDashboardDetails>(`/erp/dashboard/details?${query}`, data.workspaceId, controller.signal)
      .then((response) => { if (!controller.signal.aborted) { if (response.workspaceId !== data.workspaceId || response.currency !== data.currency) throw new Error("invalid_dashboard_context"); setResult(response); } })
      .catch((failure) => { if (!controller.signal.aborted) setError(dashboardError(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [data.workspaceId, data.currency, query, retry]);
  const money = (value: string | null) => value === null ? "—" : dashboardMoney(value, data.currency, getLocale());
  const date = (value: string | null) => value ? dashboardDate(value, getLocale()) : "—";
  return <Overlay closeLabel={text("Close", "Fechar")} description={`${data.currency} · ${current ? `${text("Current position", "Posição atual")} ${date(data.asOf)}` : `${date(data.period.from)} – ${date(data.period.to)}`} · UTC`} footer={<div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-text-muted">{result ? `${result.total} ${text("records", "registros")} · ${text("Page", "Página")} ${page}/${Math.max(1, Math.ceil(result.total / 25))}` : ""}</p><div className="flex gap-2"><Button disabled={loading || page <= 1} onClick={() => setPage((value) => value - 1)} size="sm">{text("Previous", "Anterior")}</Button><Button disabled={loading || !result || page * 25 >= result.total} onClick={() => setPage((value) => value + 1)} size="sm">{text("Next", "Próxima")}</Button><Button onClick={onClose} size="sm">{text("Close", "Fechar")}</Button></div></div>} onClose={onClose} open size="lg" title={target.title}>
    <div className="space-y-4"><Alert tone="info">{target.kind === "receipts" ? text("Receipts are listed by actual payment date. Voided receipts are excluded, even for older invoices.", "Recebimentos são listados pela data do pagamento. Estornos são excluídos, inclusive em cobranças antigas.") : current ? text("These are current balances across all dates, in the selected currency. The period filter does not limit the current position.", "Estes são saldos atuais de todas as datas, na moeda selecionada. O filtro de período não limita a posição atual.") : text("Only valid documents in the selected business-date period and currency are included.", "Inclui somente documentos válidos no período de negócio e na moeda selecionados.")}</Alert>
      {loading ? <LoadingState label={text("Loading source records…", "Carregando registros de origem…")} /> : error ? <Alert tone="danger"><p>{error}</p><Button className="mt-3" onClick={() => setRetry((value) => value + 1)} size="sm">{text("Try again", "Tentar novamente")}</Button></Alert> : !result?.rows.length ? <EmptyState title={text("No records", "Nenhum registro")} /> : <>
        <div className="hidden overflow-x-auto rounded-xl border border-surface-border md:block"><table className="w-full text-left text-xs"><thead className="bg-surface-canvas text-text-muted"><tr>{[text("Record / counterparty", "Registro / contraparte"), text("Status", "Estado"), text("Business date", "Data de negócio"), text("Due date", "Vencimento"), target.kind === "inventory" ? text("Value at catalog cost", "Valor ao custo cadastrado") : text("Amount", "Valor"), target.kind === "inventory" ? text("Quantity", "Quantidade") : text("Open balance", "Saldo aberto")].map((label) => <th className="whitespace-nowrap px-4 py-3 font-semibold" key={label} scope="col">{label}</th>)}</tr></thead><tbody className="divide-y divide-surface-border">{result.rows.map((row) => <tr key={row.id}><td className="max-w-xs break-words px-4 py-3"><p className="font-semibold">{row.label}</p><p className="mt-1 text-text-muted">{row.party ?? "—"}</p></td><td className="px-4 py-3"><Badge>{statusName(row.status)}</Badge></td><td className="whitespace-nowrap px-4 py-3 text-text-muted">{date(row.date)}</td><td className="whitespace-nowrap px-4 py-3 text-text-muted">{date(row.dueDate)}</td><td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{money(row.amount)}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{target.kind === "inventory" ? row.quantity : money(row.balance)}</td></tr>)}</tbody></table></div>
        <div className="space-y-3 md:hidden">{result.rows.map((row) => <article className="rounded-xl border border-surface-border bg-surface-panel p-4" key={row.id}><p className="break-words text-sm font-semibold">{row.label}</p><p className="mt-1 break-words text-xs text-text-muted">{row.party}</p><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><Badge>{statusName(row.status)}</Badge><span className="text-sm font-semibold tabular-nums">{money(row.amount)}</span></div><dl className="mt-3 grid grid-cols-2 gap-2 border-t border-surface-border pt-3 text-xs"><div><dt className="text-text-muted">{text("Date / due", "Data / vencimento")}</dt><dd className="mt-1">{date(row.date)} / {date(row.dueDate)}</dd></div><div><dt className="text-text-muted">{target.kind === "inventory" ? text("Quantity", "Quantidade") : text("Open balance", "Saldo aberto")}</dt><dd className="mt-1 font-semibold">{target.kind === "inventory" ? row.quantity : money(row.balance)}</dd></div></dl></article>)}</div>
      </>}
    </div>
  </Overlay>;
}
