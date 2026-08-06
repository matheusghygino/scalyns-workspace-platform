import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState } from "react";

interface OrderRecord {
  id: string;
  number: string;
  status: string;
  customerId: string;
  customerName: string | null;
  quoteId: string | null;
  subtotal: string;
  discountTotal: string;
  total: string;
  currency: string;
  notes: string | null;
  terms: string | null;
  lines: OrderLineRecord[];
  createdAt: string;
}

interface OrderLineRecord {
  id: string;
  name: string;
  quantity: number;
  unitPrice: string;
  discountPercent: string;
  total: string;
}

const orderStatuses = ["draft", "confirmed", "in_progress", "fulfilled", "partially_invoiced", "invoiced", "canceled"];

export function OrdersPage(props: { workspaceId: string }) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [detailOrder, setDetailOrder] = useState<OrderRecord | null>(null);
  const limit = 25;

  useEffect(() => { void loadAll(); }, [props.workspaceId, search, statusFilter, page]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter) params.set("status", statusFilter);
      params.set("page", String(page));
      params.set("limit", String(limit));
      const response = await fetchJson(`/erp/orders?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load orders");
      setOrders(payload.orders ?? []);
      setTotal(payload.total ?? 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load orders");
    } finally {
      setLoading(false);
    }
  }

  async function handleAction(orderId: string, action: string) {
    setError("");
    try {
      const response = await fetchJson(`/erp/orders/${orderId}/${action}`, { csrf: true, method: "POST", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Action failed");
      setDetailOrder(null);
      setSuccess(t(`erp.orders.${action}_success`));
      void loadAll();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Action failed");
    }
  }

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div><h2 className="text-2xl font-semibold tracking-tight">{t("erp.orders.list_title")}</h2><p className="mt-1 text-sm text-slate-500">{t("erp.orders.list_description")}</p></div>
      </div>
      {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
      {success && <Banner variant="success" message={success} onClose={() => setSuccess("")} />}
      <div className="flex flex-wrap gap-3">
        <input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:w-auto sm:min-w-[280px]" placeholder={t("erp.orders.search_placeholder")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">{t("erp.orders.filter_all")}</option>
          {orderStatuses.map((s) => <option key={s} value={s}>{t(`erp.orders.status_${s}`)}</option>)}
        </select>
      </div>
      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : orders.length === 0 ? <EmptyState /> : <><OrderTable orders={orders} onView={setDetailOrder} />{totalPages > 1 && <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />}</>}
      {detailOrder && <OrderDetailDrawer order={detailOrder} onClose={() => setDetailOrder(null)} onAction={(action) => { if (confirm(t(`erp.orders.${action}_confirm`))) void handleAction(detailOrder.id, action); }} />}
    </div>
  );
}

function OrderTable(props: { orders: OrderRecord[]; onView: (o: OrderRecord) => void }) {
  return <div className="hidden overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm md:block"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.orders.number")}</th><th className="px-4 py-3 font-medium">{t("erp.orders.customer")}</th><th className="px-4 py-3 font-medium">{t("erp.orders.total")}</th><th className="px-4 py-3 font-medium">{t("erp.orders.status")}</th><th className="px-4 py-3 font-medium">{t("erp.orders.date")}</th><th className="px-4 py-3 font-medium">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-slate-100">{props.orders.map((order) => <tr className="hover:bg-slate-50 cursor-pointer" key={order.id} onClick={() => props.onView(order)}><td className="px-4 py-3 font-medium text-slate-900">{order.number}</td><td className="px-4 py-3 text-slate-600">{order.customerName || "-"}</td><td className="px-4 py-3 font-medium text-slate-900">{formatMoney(order.total, order.currency)}</td><td className="px-4 py-3"><OrderStatusBadge status={order.status} /></td><td className="px-4 py-3 text-slate-600">{new Date(order.createdAt).toLocaleDateString()}</td><td className="px-4 py-3"><button className="text-sm text-slate-600 hover:text-slate-950" onClick={(e) => { e.stopPropagation(); props.onView(order); }} type="button">{t("common.view")}</button></td></tr>)}</tbody></table></div>;
}

function OrderDetailDrawer(props: { order: OrderRecord; onAction: (action: string) => void; onClose: () => void }) {
  const { order } = props;
  const isDraft = order.status === "draft";
  const isConfirmed = order.status === "confirmed";
  const isInProgress = order.status === "in_progress";

  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-2xl overflow-auto bg-white p-6 shadow-xl"><div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{t("erp.orders.view")}</h2><button className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600" onClick={props.onClose} type="button">{t("common.close")}</button></div><div className="space-y-6"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-2xl font-semibold text-slate-900">{order.number}</h3><p className="mt-1 text-sm text-slate-500">{order.customerName || "-"}{order.quoteId ? ` | ${t("erp.orders.from_quote")}` : ""}</p></div><OrderStatusBadge status={order.status} /></div><div className="grid gap-4 sm:grid-cols-3"><DetailField label={t("erp.orders.date")} value={new Date(order.createdAt).toLocaleDateString()} /><DetailField label={t("erp.orders.currency")} value={order.currency} /><DetailField label={t("erp.orders.total")} value={formatMoney(order.total, order.currency)} /></div><div><h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.orders.lines")}</h4><div className="overflow-hidden rounded-lg border"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase text-slate-500"><th className="px-3 py-2 font-medium">{t("erp.orders.line_name")}</th><th className="px-3 py-2 font-medium">{t("erp.orders.line_qty")}</th><th className="px-3 py-2 font-medium">{t("erp.orders.line_unit_price")}</th><th className="px-3 py-2 text-right font-medium">{t("erp.orders.line_subtotal")}</th></tr></thead><tbody className="divide-y divide-slate-100">{order.lines.map((line) => <tr key={line.id}><td className="px-3 py-2">{line.name}</td><td className="px-3 py-2">{line.quantity}</td><td className="px-3 py-2">{formatMoney(line.unitPrice, order.currency)}</td><td className="px-3 py-2 text-right font-medium">{formatMoney(line.total, order.currency)}</td></tr>)}</tbody></table></div><div className="mt-2 text-right text-base font-semibold"><span>{t("erp.orders.total_label")}: {formatMoney(order.total, order.currency)}</span></div></div>{order.notes && <DetailField label={t("erp.orders.notes")} value={order.notes} />}<div className="flex flex-wrap gap-2 border-t pt-5">{isDraft && <><button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white" onClick={() => props.onAction("confirm")} type="button">{t("erp.orders.confirm")}</button></>}{isConfirmed && <><button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white" onClick={() => props.onAction("fulfill")} type="button">{t("erp.orders.fulfill")}</button><button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" onClick={() => props.onAction("cancel")} type="button">{t("erp.orders.cancel")}</button></>}{isInProgress && <button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" onClick={() => props.onAction("cancel")} type="button">{t("erp.orders.cancel")}</button>}</div></div></div></div>;
}

function EmptyState() { return <div className="flex items-center justify-center py-20"><div className="text-center"><h3 className="text-lg font-semibold text-slate-950">{t("erp.orders.no_orders_title")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.orders.no_orders_description")}</p></div></div>; }
function OrderStatusBadge(props: { status: string }) { const colors: Record<string, string> = { draft: "bg-slate-100 text-slate-600", confirmed: "bg-blue-100 text-blue-800", in_progress: "bg-amber-100 text-amber-800", fulfilled: "bg-green-100 text-green-800", partially_invoiced: "bg-violet-100 text-violet-800", invoiced: "bg-green-200 text-green-900", canceled: "bg-slate-200 text-slate-500" }; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100 text-slate-600"}`}>{t(`erp.orders.status_${props.status}`)}</span>; }
function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) { if (props.totalPages <= 1) return null; return <div className="flex items-center justify-center gap-2 pt-2"><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)} type="button">&larr;</button><span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page >= props.totalPages} onClick={() => props.onPageChange(props.page + 1)} type="button">&rarr;</button></div>; }
function Banner(props: { variant: "error" | "success"; message: string; onClose: () => void }) { const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"; return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 text-current opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button></div>; }
function DetailField(props: { label: string; value: string | null | undefined }) { return <div><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p><p className="mt-0.5 text-sm text-slate-900">{props.value || "-"}</p></div>; }
function formatMoney(value: string | null | undefined, currency: string): string { return value ? `${currency} ${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-"; }
