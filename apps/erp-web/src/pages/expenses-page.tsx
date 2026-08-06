import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent } from "react";

interface ExpenseRecord {
  id: string;
  type: "expense" | "bill";
  status: string;
  description: string;
  vendorId: string | null;
  vendorName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  amount: string;
  amountPaid: string;
  balanceDue: string;
  currency: string;
  dueDate: string | null;
  paymentMethod: string | null;
  referenceNumber: string | null;
  notes: string | null;
  createdAt: string;
}

interface VendorOption { id: string; displayName: string }
interface CategoryOption { id: string; name: string; color: string | null }

const statuses = ["draft", "open", "partially_paid", "paid", "overdue", "canceled"];
const methods = ["cash", "bank_transfer", "credit_card", "debit_card", "check", "pix", "other"];

export function ExpensesPage(props: { workspaceId: string }) {
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [counts, setCounts] = useState({ total: 0, open: 0, overdue: 0, paid: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [drawer, setDrawer] = useState<"create" | "edit" | null>(null);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [detailExpense, setDetailExpense] = useState<ExpenseRecord | null>(null);
  const [payTarget, setPayTarget] = useState<ExpenseRecord | null>(null);
  const limit = 25;

  useEffect(() => { void loadAll(); }, [props.workspaceId, search, statusFilter, typeFilter, page]);
  useEffect(() => { void loadLookups(); }, [props.workspaceId]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: String(limit), page: String(page) });
      if (search) params.set("search", search);
      if (statusFilter) params.set("status", statusFilter);
      if (typeFilter) params.set("type", typeFilter);
      const response = await fetchJson(`/erp/expenses?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load expenses");
      setExpenses(payload.expenses ?? []);
      setTotal(payload.total ?? 0);
      setCounts(payload.counts ?? { total: 0, open: 0, overdue: 0, paid: 0 });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load expenses");
    } finally {
      setLoading(false);
    }
  }

  async function loadLookups() {
    try {
      const [vendorResponse, categoryResponse] = await Promise.all([
        fetchJson("/erp/vendors?limit=100", { workspaceId: props.workspaceId }),
        fetchJson("/erp/expense-categories", { workspaceId: props.workspaceId }),
      ]);
      const vendorPayload = await vendorResponse.json();
      const categoryPayload = await categoryResponse.json();
      if (vendorResponse.ok) setVendors(vendorPayload.vendors ?? []);
      if (categoryResponse.ok) setCategories(categoryPayload.categories ?? []);
    } catch { /* forms remain usable without lookups */ }
  }

  async function cancelExpense(expense: ExpenseRecord) {
    const reason = prompt(t("erp.expenses.cancel_reason"));
    if (!reason) return;
    try {
      const response = await fetchJson(`/erp/expenses/${expense.id}/cancel`, { body: { reason }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to cancel");
      setSuccess(t("erp.expenses.canceled"));
      setDetailExpense(null);
      void loadAll();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Failed to cancel"); }
  }

  async function archiveExpense(expense: ExpenseRecord) {
    if (!confirm(t("erp.expenses.delete_confirm"))) return;
    try {
      const response = await fetchJson(`/erp/expenses/${expense.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to delete");
      setSuccess(t("erp.expenses.archived"));
      void loadAll();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Failed to delete"); }
  }

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><h2 className="text-2xl font-semibold tracking-tight">{t("erp.expenses.list_title")}</h2><p className="mt-1 text-sm text-slate-500">{t("erp.expenses.list_description")}</p></div>
        <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => { setEditingExpense(null); setDrawer("create"); }} type="button">{t("erp.expenses.new")}</button>
      </div>

      {error && <Banner message={error} variant="error" onClose={() => setError("")} />}
      {success && <Banner message={success} variant="success" onClose={() => setSuccess("")} />}

      <div className="grid gap-4 sm:grid-cols-4">
        <Summary label={t("erp.expenses.total")} value={counts.total} />
        <Summary label={t("erp.expenses.open")} value={counts.open} />
        <Summary danger label={t("erp.expenses.overdue")} value={counts.overdue} />
        <Summary label={t("erp.expenses.paid")} value={counts.paid} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:w-auto sm:min-w-[280px]" placeholder={t("erp.expenses.search_placeholder")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}><option value="">{t("erp.expenses.all_types")}</option><option value="expense">{t("erp.expenses.type_expense")}</option><option value="bill">{t("erp.expenses.type_bill")}</option></select>
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}><option value="">{t("erp.expenses.all_statuses")}</option>{statuses.map((s) => <option key={s} value={s}>{t(`erp.expenses.status_${s}`)}</option>)}</select>
      </div>

      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : expenses.length === 0 ? <EmptyState onNew={() => setDrawer("create")} /> : <><ExpensesTable expenses={expenses} onArchive={archiveExpense} onEdit={(e) => { setEditingExpense(e); setDrawer("edit"); }} onPay={setPayTarget} onView={setDetailExpense} /><ExpenseCards expenses={expenses} onView={setDetailExpense} />{totalPages > 1 && <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />}</>}

      {(drawer === "create" || drawer === "edit") && <ExpenseForm categories={categories} expense={drawer === "edit" ? editingExpense : null} onClose={() => { setDrawer(null); setEditingExpense(null); }} onSaved={() => { setDrawer(null); setEditingExpense(null); void loadAll(); setSuccess(t(drawer === "create" ? "erp.expenses.created" : "erp.expenses.updated")); }} vendors={vendors} workspaceId={props.workspaceId} />}
      {detailExpense && <ExpenseDetail expense={detailExpense} onCancel={cancelExpense} onClose={() => setDetailExpense(null)} onEdit={(e) => { setDetailExpense(null); setEditingExpense(e); setDrawer("edit"); }} onPay={setPayTarget} />}
      {payTarget && <PayExpenseModal expense={payTarget} onClose={() => setPayTarget(null)} onSaved={() => { setPayTarget(null); setDetailExpense(null); void loadAll(); setSuccess(t("erp.expenses.paid_success")); }} workspaceId={props.workspaceId} />}
    </div>
  );
}

function ExpenseForm(props: { categories: CategoryOption[]; expense: ExpenseRecord | null; onClose: () => void; onSaved: () => void; vendors: VendorOption[]; workspaceId: string }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      amount: Number(form.get("amount") ?? 0), categoryId: text(form, "categoryId"), currency: text(form, "currency") || "BRL", description: text(form, "description"), dueDate: text(form, "dueDate"), issueDate: text(form, "issueDate"), notes: text(form, "notes"), paymentMethod: text(form, "paymentMethod"), referenceNumber: text(form, "referenceNumber"), status: text(form, "status") || "open", type: text(form, "type") || "expense", vendorId: text(form, "vendorId"),
    };
    if (!payload.description || payload.amount <= 0) { setError(t("erp.expenses.required_fields")); return; }
    setSaving(true); setError("");
    try {
      const response = await fetchJson(props.expense ? `/erp/expenses/${props.expense.id}` : "/erp/expenses", { body: payload, csrf: true, method: props.expense ? "PATCH" : "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Failed to save");
      props.onSaved();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Failed to save"); } finally { setSaving(false); }
  }
  const expense = props.expense;
  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-2xl overflow-auto bg-white p-6 shadow-xl"><div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{expense ? t("erp.expenses.edit") : t("erp.expenses.new")}</h2><button className="rounded-lg border px-3 py-1 text-sm" onClick={props.onClose} type="button">{t("common.close")}</button></div>{error && <Banner message={error} variant="error" onClose={() => setError("")} />}<form className="space-y-5" onSubmit={submit}><div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm sm:col-span-2"><span className="font-medium">{t("erp.expenses.description")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.description ?? ""} name="description" required /></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.type")}</span><select className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.type ?? "expense"} name="type"><option value="expense">{t("erp.expenses.type_expense")}</option><option value="bill">{t("erp.expenses.type_bill")}</option></select></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.status")}</span><select className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.status === "draft" ? "draft" : "open"} name="status"><option value="open">{t("erp.expenses.status_open")}</option><option value="draft">{t("erp.expenses.status_draft")}</option></select></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.amount")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.amount ?? ""} min="0.01" name="amount" required step="0.01" type="number" /></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.currency")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.currency ?? "BRL"} maxLength={3} name="currency" /></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.vendor")}</span><select className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.vendorId ?? ""} name="vendorId"><option value="">-</option>{props.vendors.map((v) => <option key={v.id} value={v.id}>{v.displayName}</option>)}</select></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.category")}</span><select className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.categoryId ?? ""} name="categoryId"><option value="">-</option>{props.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.issue_date")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={toDateInput(expense?.createdAt)} name="issueDate" type="date" /></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.due_date")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={toDateInput(expense?.dueDate)} name="dueDate" type="date" /></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.payment_method")}</span><select className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.paymentMethod ?? ""} name="paymentMethod"><option value="">-</option>{methods.map((m) => <option key={m} value={m}>{t(`erp.invoices.method_${m}`)}</option>)}</select></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.reference")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.referenceNumber ?? ""} name="referenceNumber" /></label><label className="block text-sm sm:col-span-2"><span className="font-medium">{t("erp.expenses.notes")}</span><textarea className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" defaultValue={expense?.notes ?? ""} name="notes" rows={3} /></label></div><div className="flex justify-end gap-3 border-t pt-5"><button className="rounded-lg border px-4 py-2 text-sm" onClick={props.onClose} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? t("common.saving") : t("common.save")}</button></div></form></div></div>;
}

function ExpensesTable(props: { expenses: ExpenseRecord[]; onArchive: (e: ExpenseRecord) => void; onEdit: (e: ExpenseRecord) => void; onPay: (e: ExpenseRecord) => void; onView: (e: ExpenseRecord) => void }) {
  return <div className="hidden overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm md:block"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.expenses.description")}</th><th className="px-4 py-3 font-medium">{t("erp.expenses.vendor")}</th><th className="px-4 py-3 font-medium">{t("erp.expenses.category")}</th><th className="px-4 py-3 font-medium">{t("erp.expenses.amount")}</th><th className="px-4 py-3 font-medium">{t("erp.expenses.balance")}</th><th className="px-4 py-3 font-medium">{t("erp.expenses.due_date")}</th><th className="px-4 py-3 font-medium">{t("erp.expenses.status")}</th><th className="px-4 py-3 font-medium">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-slate-100">{props.expenses.map((expense) => <tr className="hover:bg-slate-50" key={expense.id}><td className="px-4 py-3 font-medium text-slate-900">{expense.description}</td><td className="px-4 py-3 text-slate-600">{expense.vendorName || "-"}</td><td className="px-4 py-3 text-slate-600">{expense.categoryName || "-"}</td><td className="px-4 py-3 font-medium">{formatMoney(expense.amount, expense.currency)}</td><td className="px-4 py-3 font-medium">{formatMoney(expense.balanceDue, expense.currency)}</td><td className="px-4 py-3 text-slate-600">{expense.dueDate ? new Date(expense.dueDate).toLocaleDateString() : "-"}</td><td className="px-4 py-3"><StatusBadge status={expense.status} /></td><td className="px-4 py-3"><div className="flex flex-wrap gap-2"><button className="text-xs text-slate-600 hover:text-slate-950" onClick={() => props.onView(expense)} type="button">{t("common.view")}</button>{!["paid", "canceled"].includes(expense.status) && <button className="text-xs text-slate-600 hover:text-slate-950" onClick={() => props.onEdit(expense)} type="button">{t("common.edit")}</button>}{!["paid", "canceled"].includes(expense.status) && <button className="text-xs text-green-700 hover:text-green-900" onClick={() => props.onPay(expense)} type="button">{t("erp.expenses.pay")}</button>}{!["paid", "partially_paid"].includes(expense.status) && <button className="text-xs text-red-600 hover:text-red-800" onClick={() => props.onArchive(expense)} type="button">{t("common.delete")}</button>}</div></td></tr>)}</tbody></table></div>;
}

function ExpenseCards(props: { expenses: ExpenseRecord[]; onView: (e: ExpenseRecord) => void }) { return <div className="space-y-3 md:hidden">{props.expenses.map((expense) => <div className="rounded-panel border border-surface-border bg-white p-4 shadow-sm" key={expense.id}><div className="flex justify-between gap-3"><div><p className="font-medium text-slate-900">{expense.description}</p><p className="text-sm text-slate-500">{expense.vendorName || expense.categoryName || "-"}</p></div><StatusBadge status={expense.status} /></div><div className="mt-3 flex items-end justify-between border-t pt-3"><div><p className="text-xs text-slate-500">{t("erp.expenses.balance")}</p><p className="font-semibold">{formatMoney(expense.balanceDue, expense.currency)}</p></div><button className="text-sm font-medium text-slate-600" onClick={() => props.onView(expense)} type="button">{t("common.view")}</button></div></div>)}</div>; }

function ExpenseDetail(props: { expense: ExpenseRecord; onCancel: (e: ExpenseRecord) => void; onClose: () => void; onEdit: (e: ExpenseRecord) => void; onPay: (e: ExpenseRecord) => void }) { const e = props.expense; return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-xl overflow-auto bg-white p-6 shadow-xl"><div className="mb-6 flex items-start justify-between"><div><h2 className="text-xl font-semibold">{e.description}</h2><p className="mt-1 text-sm text-slate-500">{e.vendorName || e.categoryName || "-"}</p></div><button className="rounded-lg border px-3 py-1 text-sm" onClick={props.onClose}>{t("common.close")}</button></div><div className="grid grid-cols-2 gap-4 text-sm"><Info label={t("erp.expenses.amount")} value={formatMoney(e.amount, e.currency)} /><Info label={t("erp.expenses.balance")} value={formatMoney(e.balanceDue, e.currency)} /><Info label={t("erp.expenses.status")} value={t(`erp.expenses.status_${e.status}`)} /><Info label={t("erp.expenses.due_date")} value={e.dueDate ? new Date(e.dueDate).toLocaleDateString() : "-"} /><Info label={t("erp.expenses.reference")} value={e.referenceNumber || "-"} /><Info label={t("erp.expenses.payment_method")} value={e.paymentMethod ? t(`erp.invoices.method_${e.paymentMethod}`) : "-"} /></div>{e.notes ? <div className="mt-6"><p className="text-xs font-semibold uppercase text-slate-500">{t("erp.expenses.notes")}</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{e.notes}</p></div> : null}<div className="mt-6 flex flex-wrap gap-2 border-t pt-5">{!["paid", "canceled"].includes(e.status) && <button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white" onClick={() => props.onPay(e)}>{t("erp.expenses.pay")}</button>}{!["paid", "canceled"].includes(e.status) && <button className="rounded-lg border px-4 py-2 text-sm" onClick={() => props.onEdit(e)}>{t("common.edit")}</button>}{e.status !== "paid" && e.status !== "canceled" && <button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" onClick={() => props.onCancel(e)}>{t("erp.expenses.cancel")}</button>}</div></div></div>; }

function PayExpenseModal(props: { expense: ExpenseRecord; onClose: () => void; onSaved: () => void; workspaceId: string }) {
  const [amount, setAmount] = useState(Number(props.expense.balanceDue)); const [method, setMethod] = useState("pix"); const [reference, setReference] = useState(""); const [saving, setSaving] = useState(false); const [error, setError] = useState("");
  async function submit(event: FormEvent) { event.preventDefault(); setSaving(true); setError(""); try { const response = await fetchJson(`/erp/expenses/${props.expense.id}/pay`, { body: { amount, paymentMethod: method, referenceNumber: reference }, csrf: true, method: "POST", workspaceId: props.workspaceId }); const payload = await response.json(); if (!response.ok) throw new Error(payload.message ?? "Failed to pay"); props.onSaved(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Failed to pay"); } finally { setSaving(false); } }
  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/40"><section className="w-full max-w-md rounded-panel bg-white p-6 shadow-xl"><h3 className="text-lg font-semibold">{t("erp.expenses.pay")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.expenses.balance")}: {formatMoney(props.expense.balanceDue, props.expense.currency)}</p>{error && <div className="mt-3"><Banner message={error} variant="error" onClose={() => setError("")} /></div>}<form className="mt-4 space-y-4" onSubmit={submit}><label className="block text-sm"><span className="font-medium">{t("erp.expenses.payment_amount")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" max={Number(props.expense.balanceDue)} min={0.01} onChange={(e) => setAmount(Number(e.target.value))} required step="0.01" type="number" value={amount} /></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.payment_method")}</span><select className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" onChange={(e) => setMethod(e.target.value)} value={method}>{methods.map((m) => <option key={m} value={m}>{t(`erp.invoices.method_${m}`)}</option>)}</select></label><label className="block text-sm"><span className="font-medium">{t("erp.expenses.reference")}</span><input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" onChange={(e) => setReference(e.target.value)} value={reference} /></label><div className="flex justify-end gap-3 border-t pt-4"><button className="rounded-lg border px-4 py-2 text-sm" onClick={props.onClose} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? t("common.saving") : t("common.save")}</button></div></form></section></div>;
}

function Summary(props: { danger?: boolean; label: string; value: number }) { return <div className="rounded-[22px] border border-surface-border bg-white p-5 shadow-sm"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p><p className={`mt-2 text-3xl font-semibold tracking-tight ${props.danger && props.value > 0 ? "text-red-600" : "text-slate-950"}`}>{props.value}</p></div>; }
function StatusBadge(props: { status: string }) { const colors: Record<string, string> = { canceled: "bg-slate-200 text-slate-600", draft: "bg-slate-100 text-slate-600", open: "bg-blue-100 text-blue-800", overdue: "bg-red-100 text-red-800", paid: "bg-green-100 text-green-800", partially_paid: "bg-amber-100 text-amber-800" }; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100"}`}>{t(`erp.expenses.status_${props.status}`)}</span>; }
function Info(props: { label: string; value: string }) { return <div><p className="text-xs font-medium uppercase text-slate-500">{props.label}</p><p className="mt-1 text-sm text-slate-900">{props.value}</p></div>; }
function EmptyState(props: { onNew: () => void }) { return <div className="flex items-center justify-center py-20"><div className="text-center"><h3 className="text-lg font-semibold">{t("erp.expenses.no_expenses")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.expenses.no_expenses_desc")}</p><button className="mt-4 rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white" onClick={props.onNew} type="button">{t("erp.expenses.new")}</button></div></div>; }
function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) { return <div className="flex items-center justify-center gap-2 pt-2"><button className="rounded-lg border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)} type="button">&larr;</button><span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span><button className="rounded-lg border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page >= props.totalPages} onClick={() => props.onPageChange(props.page + 1)} type="button">&rarr;</button></div>; }
function Banner(props: { message: string; onClose: () => void; variant: "error" | "success" }) { const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"; return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button></div>; }
function formatMoney(value: string | null | undefined, currency: string): string { return value ? `${currency} ${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-"; }
function text(form: FormData, key: string): string { return String(form.get(key) ?? "").trim(); }
function toDateInput(value: string | null | undefined): string { return value ? new Date(value).toISOString().slice(0, 10) : ""; }
