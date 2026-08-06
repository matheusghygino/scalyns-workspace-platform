import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent } from "react";

interface InvoiceRecord {
  id: string;
  number: string;
  status: string;
  customerId: string;
  customerName: string | null;
  orderId: string | null;
  subtotal: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
  currency: string;
  dueDate: string | null;
  notes: string | null;
  lines: Array<{ id: string; name: string; quantity: number; unitPrice: string; total: string }>;
  payments: Array<{ id: string; amount: string; method: string; reference: string | null; notes: string | null; status: string; createdAt: string }>;
  createdAt: string;
}

const invoiceStatuses = ["draft", "issued", "partially_paid", "paid", "overdue", "void"];
const paymentMethods = ["cash", "bank_transfer", "credit_card", "debit_card", "check", "pix", "other"];

export function InvoicesPage(props: { workspaceId: string }) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [detailInvoice, setDetailInvoice] = useState<InvoiceRecord | null>(null);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const limit = 25;

  useEffect(() => { void loadAll(); }, [props.workspaceId, search, statusFilter, page]);

  async function loadAll() {
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter) params.set("status", statusFilter);
      params.set("page", String(page)); params.set("limit", String(limit));
      const response = await fetchJson(`/erp/invoices?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed");
      setInvoices(payload.invoices ?? []); setTotal(payload.total ?? 0);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Failed"); } finally { setLoading(false); }
  }

  async function handleAction(invoiceId: string, action: string, body?: Record<string, unknown>) {
    setError("");
    try {
      const response = await fetchJson(`/erp/invoices/${invoiceId}/${action}`, { body, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed");
      setSuccess(t(`erp.invoices.${action}_ok`));
      void loadAll();
      if (payload.invoice) setDetailInvoice(payload.invoice);
      setShowPaymentForm(false);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Failed"); }
  }

  const totalPages = Math.ceil(total / limit);

  return <div className="space-y-4">
    <div className="flex items-start justify-between"><div><h2 className="text-2xl font-semibold tracking-tight">{t("erp.invoices.list_title")}</h2><p className="mt-1 text-sm text-slate-500">{t("erp.invoices.list_description")}</p></div></div>
    {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
    {success && <Banner variant="success" message={success} onClose={() => setSuccess("")} />}
    <div className="flex flex-wrap gap-3">
      <input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:w-auto sm:min-w-[280px]" placeholder={t("erp.invoices.search_placeholder")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}><option value="">{t("erp.invoices.filter_all")}</option>{invoiceStatuses.map((s) => <option key={s} value={s}>{t(`erp.invoices.status_${s}`)}</option>)}</select>
    </div>
    {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : invoices.length === 0 ? <EmptyState /> : <><InvoiceTable invoices={invoices} onView={setDetailInvoice} />{totalPages > 1 && <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />}</>}
    {detailInvoice && <InvoiceDetailDrawer invoice={detailInvoice} onClose={() => setDetailInvoice(null)} onIssue={(id) => { if (confirm(t("erp.invoices.issue_confirm"))) void handleAction(id, "issue"); }} onVoid={(id) => { const reason = prompt(t("erp.invoices.void_placeholder")); if (reason) void handleAction(id, "void", { reason }); }} onRecordPayment={() => setShowPaymentForm(true)} />}
    {showPaymentForm && detailInvoice && <PaymentForm invoiceId={detailInvoice.id} balanceDue={detailInvoice.balanceDue} currency={detailInvoice.currency} workspaceId={props.workspaceId} onClose={() => setShowPaymentForm(false)} onSaved={(amount, method, ref, notes, date) => void handleAction(detailInvoice.id, "payments", { amount, method, reference: ref || "", notes: notes || "", paymentDate: date || "" })} />}
  </div>;
}

function InvoiceTable(props: { invoices: InvoiceRecord[]; onView: (inv: InvoiceRecord) => void }) {
  return <div className="hidden overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm md:block"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.invoices.number")}</th><th className="px-4 py-3 font-medium">{t("erp.invoices.customer")}</th><th className="px-4 py-3 font-medium">{t("erp.invoices.total")}</th><th className="px-4 py-3 font-medium">{t("erp.invoices.balance")}</th><th className="px-4 py-3 font-medium">{t("erp.invoices.due_date")}</th><th className="px-4 py-3 font-medium">{t("erp.invoices.status")}</th><th className="px-4 py-3 font-medium">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-slate-100">{props.invoices.map((inv) => <tr className="hover:bg-slate-50 cursor-pointer" key={inv.id} onClick={() => props.onView(inv)}><td className="px-4 py-3 font-medium text-slate-900">{inv.number}</td><td className="px-4 py-3 text-slate-600">{inv.customerName || "-"}</td><td className="px-4 py-3 font-medium">{formatMoney(inv.total, inv.currency)}</td><td className="px-4 py-3 font-medium">{formatMoney(inv.balanceDue, inv.currency)}</td><td className="px-4 py-3 text-slate-600">{inv.dueDate ? new Date(inv.dueDate).toLocaleDateString() : "-"}</td><td className="px-4 py-3"><Badge status={inv.status} /></td><td className="px-4 py-3"><button className="text-sm text-slate-600 hover:text-slate-950" onClick={(e) => { e.stopPropagation(); props.onView(inv); }} type="button">{t("common.view")}</button></td></tr>)}</tbody></table></div>;
}

function InvoiceDetailDrawer(props: { invoice: InvoiceRecord; onClose: () => void; onIssue: (id: string) => void; onRecordPayment: () => void; onVoid: (id: string) => void }) {
  const inv = props.invoice;
  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-2xl overflow-auto bg-white p-6 shadow-xl"><h2 className="mb-4 text-xl font-semibold">{t("erp.invoices.view")}</h2><button className="absolute right-6 top-6 rounded-lg border px-3 py-1 text-sm" onClick={props.onClose}>{t("common.close")}</button>
    <div className="space-y-6"><div className="flex justify-between"><div><h3 className="text-2xl font-semibold">{inv.number}</h3><p className="text-sm text-slate-500">{inv.customerName || "-"}</p></div><Badge status={inv.status} /></div>
      <div className="grid grid-cols-4 gap-3 text-sm"><D label={t("erp.invoices.total")} value={formatMoney(inv.total, inv.currency)} /><D label={t("erp.invoices.balance")} value={formatMoney(inv.balanceDue, inv.currency)} /><D label={t("erp.invoices.due_date")} value={inv.dueDate ? new Date(inv.dueDate).toLocaleDateString() : "-"} /><D label={t("erp.invoices.date")} value={new Date(inv.createdAt).toLocaleDateString()} /></div>
      {inv.lines.length > 0 && <div><h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">{t("erp.invoices.lines")}</h4><div className="overflow-hidden rounded-lg border"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs text-slate-500"><th className="px-3 py-2">{t("erp.orders.line_name")}</th><th className="px-3 py-2">{t("erp.orders.line_qty")}</th><th className="px-3 py-2">{t("erp.orders.line_unit_price")}</th><th className="px-3 py-2 text-right">{t("erp.orders.line_subtotal")}</th></tr></thead><tbody className="divide-y">{inv.lines.map((l) => <tr key={l.id}><td className="px-3 py-2">{l.name}</td><td className="px-3 py-2">{l.quantity}</td><td className="px-3 py-2">{formatMoney(l.unitPrice, inv.currency)}</td><td className="px-3 py-2 text-right font-medium">{formatMoney(l.total, inv.currency)}</td></tr>)}</tbody></table></div></div>}
      {inv.payments.length > 0 && <div><h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">{t("erp.invoices.payments")}</h4><div className="space-y-2">{inv.payments.map((p) => <div className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm" key={p.id}><div><span className="font-medium">{formatMoney(p.amount, inv.currency)}</span><span className="ml-2 text-slate-500">({t(`erp.invoices.method_${p.method}`)})</span>{p.reference ? <span className="ml-2 text-xs text-slate-400">Ref: {p.reference}</span> : null}</div><span className="text-xs text-slate-500">{new Date(p.createdAt).toLocaleDateString()}{p.status === "void" ? <span className="ml-1 text-red-600">Void</span> : null}</span></div>)}</div></div>}
      <div className="flex gap-2 border-t pt-5">{inv.status === "draft" && <button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white" onClick={() => props.onIssue(inv.id)}>{t("erp.invoices.issue")}</button>}{(["issued", "partially_paid"] as string[]).includes(inv.status) && <><button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white" onClick={props.onRecordPayment}>{t("erp.invoices.record_payment")}</button><button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" onClick={() => props.onVoid(inv.id)}>{t("erp.invoices.void")}</button></>}</div>
    </div>
  </div></div>;
}

function PaymentForm(props: { invoiceId: string; balanceDue: string; currency: string; workspaceId: string; onClose: () => void; onSaved: (amount: number, method: string, ref: string, notes: string, date: string) => void }) {
  const [amount, setAmount] = useState(Number(props.balanceDue));
  const [method, setMethod] = useState("pix");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));

  function submit(e: FormEvent) { e.preventDefault(); props.onSaved(amount, method, reference, notes, date); }

  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/40"><section className="max-h-[90vh] w-full max-w-md rounded-panel bg-white p-6 shadow-xl"><h3 className="text-lg font-semibold">{t("erp.invoices.record_payment")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.invoices.balance")}: {formatMoney(props.balanceDue, props.currency)}</p><form className="mt-4 space-y-4" onSubmit={submit}>
    <label className="block text-sm"><span className="font-medium">{t("erp.invoices.payment_amount")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" max={Number(props.balanceDue)} min={0.01} onChange={(e) => setAmount(Number(e.target.value))} required step="0.01" type="number" value={amount} /></label>
    <label className="block text-sm"><span className="font-medium">{t("erp.invoices.payment_method")}</span><select className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" onChange={(e) => setMethod(e.target.value)} value={method}>{paymentMethods.map((m) => <option key={m} value={m}>{t(`erp.invoices.method_${m}`)}</option>)}</select></label>
    <label className="block text-sm"><span className="font-medium">{t("erp.invoices.payment_reference")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" onChange={(e) => setReference(e.target.value)} value={reference} /></label>
    <label className="block text-sm"><span className="font-medium">{t("erp.invoices.payment_date")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" onChange={(e) => setDate(e.target.value)} type="date" value={date} /></label>
    <label className="block text-sm"><span className="font-medium">{t("erp.invoices.notes")}</span><textarea className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" onChange={(e) => setNotes(e.target.value)} rows={2} value={notes} /></label>
    <div className="flex justify-end gap-3 border-t pt-4"><button className="rounded-lg border px-4 py-2 text-sm" onClick={props.onClose} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white" type="submit">{t("common.save")}</button></div>
  </form></section></div>;
}

function EmptyState() { return <div className="flex items-center justify-center py-20"><div className="text-center"><h3 className="text-lg font-semibold">{t("erp.invoices.no_invoices")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.invoices.no_invoices_desc")}</p></div></div>; }
function Badge(props: { status: string }) { const colors: Record<string, string> = { draft: "bg-slate-100 text-slate-600", issued: "bg-blue-100 text-blue-800", partially_paid: "bg-amber-100 text-amber-800", paid: "bg-green-100 text-green-800", overdue: "bg-red-100 text-red-800", void: "bg-slate-200 text-slate-500" }; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100"}`}>{t(`erp.invoices.status_${props.status}`)}</span>; }
function D(props: { label: string; value: string }) { return <div><p className="text-xs font-medium uppercase text-slate-500">{props.label}</p><p className="text-sm text-slate-900">{props.value}</p></div>; }
function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) { if (props.totalPages <= 1) return null; return <div className="flex items-center justify-center gap-2 pt-2"><button className="rounded-lg border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)}>&larr;</button><span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span><button className="rounded-lg border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page >= props.totalPages} onClick={() => props.onPageChange(props.page + 1)}>&rarr;</button></div>; }
function Banner(props: { variant: "error" | "success"; message: string; onClose: () => void }) { const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"; return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 opacity-60 hover:opacity-100" onClick={props.onClose}>&times;</button></div>; }
function formatMoney(value: string | null | undefined, currency: string): string { return value ? `${currency} ${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-"; }
