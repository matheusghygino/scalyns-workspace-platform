import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState } from "react";

interface DashboardPayload {
  inventoryValue: number;
  lowStockCount: number;
  openPayables: number;
  openReceivables: number;
  ordersByStatus: Record<string, number>;
  overduePayables: number;
  overdueReceivables: number;
  quotesByStatus: Record<string, number>;
  revenue: number;
  totalExpensesThisPeriod: number;
}

export function DashboardPage(props: { workspaceId: string }) {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => { void loadDashboard(); }, [props.workspaceId]);

  async function loadDashboard() {
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson("/erp/dashboard", { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load dashboard");
      setDashboard(payload.dashboard);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }

  const cards = dashboard ? [
    { detail: t("erp.dashboard.revenue_detail"), key: "revenue", label: t("erp.dashboard.revenue"), value: formatMoney(dashboard.revenue) },
    { detail: t("erp.dashboard.receivables_detail").replace("{overdue}", formatMoney(dashboard.overdueReceivables)), key: "receivables", label: t("erp.dashboard.open_receivables"), value: formatMoney(dashboard.openReceivables), warning: dashboard.overdueReceivables > 0 },
    { detail: t("erp.dashboard.payables_detail").replace("{overdue}", formatMoney(dashboard.overduePayables)), key: "payables", label: t("erp.dashboard.open_payables"), value: formatMoney(dashboard.openPayables), warning: dashboard.overduePayables > 0 },
    { detail: t("erp.dashboard.expenses_detail"), key: "expenses", label: t("erp.dashboard.expenses_period"), value: formatMoney(dashboard.totalExpensesThisPeriod) },
    { detail: t("erp.dashboard.inventory_value_detail"), key: "inventory", label: t("erp.dashboard.inventory_value"), value: formatMoney(dashboard.inventoryValue) },
    { detail: t("erp.dashboard.low_stock_detail"), key: "low_stock", label: t("erp.dashboard.low_stock"), value: String(dashboard.lowStockCount), warning: dashboard.lowStockCount > 0 },
  ] : [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{t("nav.dashboard")}</h2>
        <p className="mt-2 text-sm text-slate-500">{t("erp.dashboard_description")}</p>
      </div>

      {error ? <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}

      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : null}

      {!loading && dashboard ? (
        <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <div className="rounded-[22px] border border-surface-border bg-white p-5 shadow-sm" key={card.key}>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
            <p className={`mt-2 text-3xl font-semibold tracking-tight ${card.warning ? "text-red-600" : "text-slate-950"}`}>{card.value}</p>
            <p className="mt-1 text-xs text-slate-400">{card.detail}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <StatusPanel entries={dashboard.quotesByStatus} labelPrefix="erp.quotes.status_" title={t("erp.dashboard.quotes_by_status")} />
        <StatusPanel entries={dashboard.ordersByStatus} labelPrefix="erp.orders.status_" title={t("erp.dashboard.orders_by_status")} />
      </div>
        </>
      ) : null}
    </div>
  );
}

function StatusPanel(props: { entries: Record<string, number>; labelPrefix: string; title: string }) {
  const rows = Object.entries(props.entries).filter(([, count]) => count > 0);
  return <section className="rounded-panel border border-surface-border bg-white p-5 shadow-sm"><h3 className="text-lg font-semibold text-slate-950">{props.title}</h3>{rows.length === 0 ? <p className="mt-4 text-sm text-slate-500">{t("erp.dashboard.no_documents")}</p> : <div className="mt-4 space-y-3">{rows.map(([status, count]) => <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm" key={status}><span className="text-slate-600">{t(`${props.labelPrefix}${status}`)}</span><span className="font-semibold text-slate-950">{count}</span></div>)}</div>}</section>;
}

function formatMoney(value: number): string {
  return `BRL ${value.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
}
