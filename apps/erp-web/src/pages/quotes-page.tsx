import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent } from "react";

interface QuoteRecord {
  id: string;
  number: string;
  status: string;
  customerId: string;
  customerName: string | null;
  subtotal: string;
  discountTotal: string;
  total: string;
  currency: string;
  notes: string | null;
  terms: string | null;
  lines: QuoteLineRecord[];
  createdAt: string;
}

interface QuoteLineRecord {
  id: string;
  itemId: string | null;
  lineType: string;
  name: string;
  description: string | null;
  quantity: number;
  unitPrice: string;
  discountAmount: string;
  discountPercent: string;
  subtotal: string;
  total: string;
}

interface CustomerRecord {
  id: string;
  displayName: string;
  primaryEmail: string | null;
}

interface ItemRecord {
  id: string;
  name: string;
  sku: string | null;
  salesPrice: string | null;
  itemType: "product" | "service";
}

const quoteStatuses = ["draft", "sent", "accepted", "rejected", "expired", "canceled"];

export function QuotesPage(props: { workspaceId: string }) {
  const [quotes, setQuotes] = useState<QuoteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [drawer, setDrawer] = useState<"create" | "edit" | null>(null);
  const [editingQuote, setEditingQuote] = useState<QuoteRecord | null>(null);
  const [detailQuote, setDetailQuote] = useState<QuoteRecord | null>(null);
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
      const response = await fetchJson(`/erp/quotes?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load quotes");
      setQuotes(payload.quotes ?? []);
      setTotal(payload.total ?? 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load quotes");
    } finally {
      setLoading(false);
    }
  }

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t("erp.quotes.list_title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("erp.quotes.list_description")}</p>
        </div>
        <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => { setEditingQuote(null); setDrawer("create"); }} type="button">
          {t("erp.quotes.new")}
        </button>
      </div>

      {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
      {success && <Banner variant="success" message={success} onClose={() => setSuccess("")} />}

      <div className="flex flex-wrap gap-3">
        <input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:w-auto sm:min-w-[280px]" placeholder={t("erp.quotes.search_placeholder")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">{t("erp.quotes.filter_all")}</option>
          {quoteStatuses.map((s) => <option key={s} value={s}>{t(`erp.quotes.status_${s}`)}</option>)}
        </select>
      </div>

      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : quotes.length === 0 ? <EmptyState onNew={() => { setEditingQuote(null); setDrawer("create"); }} /> : <><DesktopTable quotes={quotes} onView={setDetailQuote} /><MobileCards quotes={quotes} onView={setDetailQuote} />{totalPages > 1 && <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />}</>}

      {(drawer === "create" || drawer === "edit") && <QuoteFormDrawer workspaceId={props.workspaceId} quote={drawer === "edit" ? editingQuote : null} onClose={() => { setDrawer(null); setEditingQuote(null); }} onSaved={() => { setDrawer(null); setEditingQuote(null); void loadAll(); setSuccess(t(drawer === "create" ? "erp.quotes.created" : "erp.quotes.updated")); }} />}
      {detailQuote && <QuoteDetailDrawer quote={detailQuote} onClose={() => setDetailQuote(null)} onStatusChange={() => { setDetailQuote(null); void loadAll(); }} />}
    </div>
  );
}

function DesktopTable(props: { quotes: QuoteRecord[]; onView: (q: QuoteRecord) => void }) {
  return <div className="hidden overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm md:block"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.quotes.number")}</th><th className="px-4 py-3 font-medium">{t("erp.quotes.customer")}</th><th className="px-4 py-3 font-medium">{t("erp.quotes.total")}</th><th className="px-4 py-3 font-medium">{t("erp.quotes.status")}</th><th className="px-4 py-3 font-medium">{t("erp.quotes.date")}</th><th className="px-4 py-3 font-medium">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-slate-100">{props.quotes.map((quote) => <tr className="hover:bg-slate-50 cursor-pointer" key={quote.id} onClick={() => props.onView(quote)}><td className="px-4 py-3 font-medium text-slate-900">{quote.number}</td><td className="px-4 py-3 text-slate-600">{quote.customerName || "-"}</td><td className="px-4 py-3 font-medium text-slate-900">{formatMoney(quote.total, quote.currency)}</td><td className="px-4 py-3"><QuoteStatusBadge status={quote.status} /></td><td className="px-4 py-3 text-slate-600">{new Date(quote.createdAt).toLocaleDateString()}</td><td className="px-4 py-3"><button className="text-sm text-slate-600 hover:text-slate-950" onClick={(e) => { e.stopPropagation(); props.onView(quote); }} type="button">{t("common.view")}</button></td></tr>)}</tbody></table></div>;
}

function MobileCards(props: { quotes: QuoteRecord[]; onView: (q: QuoteRecord) => void }) {
  return <div className="space-y-3 md:hidden">{props.quotes.map((quote) => <div className="rounded-panel border border-surface-border bg-white p-4 shadow-sm" key={quote.id}><div className="flex items-start justify-between"><div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-900">{quote.number}</p><p className="mt-0.5 truncate text-sm text-slate-500">{quote.customerName || "-"}</p></div><QuoteStatusBadge status={quote.status} /></div><div className="mt-2 flex items-center justify-between"><span className="text-lg font-semibold text-slate-900">{formatMoney(quote.total, quote.currency)}</span><button className="text-sm font-medium text-slate-600 hover:text-slate-950" onClick={() => props.onView(quote)} type="button">{t("common.view")}</button></div></div>)}</div>;
}

function QuoteFormDrawer(props: { workspaceId: string; quote: QuoteRecord | null; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);
  const [currency, setCurrency] = useState(props.quote?.currency ?? "BRL");
  const [lines, setLines] = useState<Array<{ itemId: string; lineType: string; name: string; quantity: number; unitPrice: number; discountPercent: number }>>(
    props.quote?.lines.map((l) => ({ itemId: l.itemId ?? "", lineType: l.lineType, name: l.name, quantity: l.quantity, unitPrice: Number(l.unitPrice), discountPercent: Number(l.discountPercent) })) ?? []
  );
  const [itemSearch, setItemSearch] = useState("");
  const [items, setItems] = useState<ItemRecord[]>([]);
  const [showItemPicker, setShowItemPicker] = useState(false);
  const [notes, setNotes] = useState(props.quote?.notes ?? "");
  const [terms, setTerms] = useState(props.quote?.terms ?? "");

  const isEdit = !!props.quote;

  useEffect(() => { if (!isEdit) void searchCustomers(""); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function searchCustomers(q: string) {
    try {
      const response = await fetchJson(`/erp/customers?search=${encodeURIComponent(q)}&limit=10`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (response.ok) setCustomers(payload.customers ?? []);
    } catch { /* ignore */ }
  }

  async function searchItems(q: string) {
    try {
      const response = await fetchJson(`/erp/items?search=${encodeURIComponent(q)}&limit=10`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (response.ok) setItems(payload.items ?? []);
    } catch { /* ignore */ }
  }

  function addLine(item: ItemRecord) {
    setLines((prev) => [...prev, { itemId: item.id, lineType: item.itemType, name: item.name, quantity: 1, unitPrice: Number(item.salesPrice ?? 0), discountPercent: 0 }]);
    setShowItemPicker(false);
    setItemSearch("");
  }

  function updateLine(index: number, field: string, value: unknown) {
    setLines((prev) => prev.map((line, i) => i === index ? { ...line, [field]: value } : line));
  }

  function removeLine(index: number) {
    setLines((prev) => prev.filter((_, i) => i !== index));
  }

  function calcLineSubtotal(line: { quantity: number; unitPrice: number; discountPercent: number }) {
    return line.quantity * line.unitPrice * (1 - (line.discountPercent || 0) / 100);
  }

  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const discountTotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice * (l.discountPercent || 0) / 100, 0);
  const total = subtotal - discountTotal;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCustomer && !isEdit) { setError(t("erp.quotes.select_customer")); return; }
    if (lines.length === 0) { setError(t("erp.quotes.add_line")); return; }
    setSaving(true);
    setError("");
    const payload = {
      customerId: selectedCustomer?.id ?? props.quote?.customerId,
      currency,
      notes: notes || undefined,
      terms: terms || undefined,
      lines: lines.map((line) => ({
        itemId: line.itemId || undefined,
        lineType: line.lineType,
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent,
        discountAmount: 0,
        sortOrder: 0,
      })),
    };
    try {
      const response = await fetchJson(isEdit ? `/erp/quotes/${props.quote!.id}` : "/erp/quotes", { body: payload, csrf: true, method: isEdit ? "PATCH" : "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Failed to save");
      props.onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-3xl overflow-auto bg-white p-6 shadow-xl"><div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{isEdit ? t("erp.quotes.edit") : t("erp.quotes.new")}</h2><button className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.close")}</button></div>{error && <Banner variant="error" message={error} onClose={() => setError("")} />}<form className="space-y-5" onSubmit={handleSubmit}><div className="grid gap-4 sm:grid-cols-2">{!isEdit ? <div className="relative"><label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.quotes.customer")} *</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" placeholder={t("erp.quotes.search_placeholder")} value={customerSearch} onChange={(e) => { setCustomerSearch(e.target.value); void searchCustomers(e.target.value); }} /></label>{customers.length > 0 && <div className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-surface-border bg-white shadow-lg">{customers.map((c) => <button className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50" key={c.id} onClick={() => { setSelectedCustomer(c); setCustomerSearch(c.displayName); setCustomers([]); }} type="button">{c.displayName}{c.primaryEmail ? ` (${c.primaryEmail})` : ""}</button>)}</div>}</div> : <div className="text-sm"><span className="font-medium text-slate-700">{t("erp.quotes.customer")}</span><p className="mt-1 text-slate-900">{props.quote?.customerName || "-"}</p></div>}<label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.quotes.currency")}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" value={currency} onChange={(e) => setCurrency(e.target.value)}><option value="BRL">BRL</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label></div><div className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.quotes.lines")}</h3><div className="relative"><button className="rounded-lg border border-surface-border px-3 py-1 text-sm" onClick={() => setShowItemPicker(!showItemPicker)} type="button">{t("erp.quotes.add_line")}</button>{showItemPicker && <div className="absolute right-0 z-10 mt-1 w-80 overflow-auto rounded-lg border border-surface-border bg-white shadow-lg"><input className="w-full border-b border-surface-border px-3 py-2 text-sm" autoFocus placeholder={t("erp.items.search_placeholder")} value={itemSearch} onChange={(e) => { setItemSearch(e.target.value); void searchItems(e.target.value); }} />{items.map((item) => <button className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50" key={item.id} onClick={() => addLine(item)} type="button"><span className="font-medium">{item.name}</span>{item.sku ? <span className="ml-2 text-slate-500">({item.sku})</span> : null}<span className="float-right text-slate-600">{formatMoney(item.salesPrice, "R$")}</span></button>)}{items.length === 0 && <div className="px-3 py-2 text-sm text-slate-500">{t("common.no_results")}</div>}</div>}</div></div>{lines.length === 0 ? <p className="py-4 text-center text-sm text-slate-500">{t("erp.quotes.add_line")}</p> : <div className="space-y-2">{lines.map((line, i) => <div className="flex flex-wrap items-end gap-2 rounded-lg border border-surface-border p-3" key={i}><div className="min-w-0 flex-1"><label className="block text-xs font-medium text-slate-700">{t("erp.quotes.line_name")}</label><input className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-sm" value={line.name} onChange={(e) => updateLine(i, "name", e.target.value)} /></div><div className="w-16"><label className="block text-xs font-medium text-slate-700">{t("erp.quotes.line_qty")}</label><input className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-sm" min="1" type="number" value={line.quantity} onChange={(e) => updateLine(i, "quantity", Number(e.target.value))} /></div><div className="w-28"><label className="block text-xs font-medium text-slate-700">{t("erp.quotes.line_unit_price")}</label><input className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-sm" min="0" step="0.01" type="number" value={line.unitPrice} onChange={(e) => updateLine(i, "unitPrice", Number(e.target.value))} /></div><div className="w-20"><label className="block text-xs font-medium text-slate-700">{t("erp.quotes.line_discount")} %</label><input className="mt-1 w-full rounded border border-surface-border px-2 py-1 text-sm" max="100" min="0" type="number" value={line.discountPercent} onChange={(e) => updateLine(i, "discountPercent", Number(e.target.value))} /></div><div className="w-24 pt-5 text-right text-sm font-medium text-slate-900">{formatMoney(String(calcLineSubtotal(line)), currency)}</div><button className="ml-1 pt-5 text-xs text-red-600 hover:text-red-700" onClick={() => removeLine(i)} type="button">{t("common.remove")}</button></div>)}</div>}</div><div className="space-y-1 border-t border-slate-100 pt-3 text-right text-sm"><div className="flex justify-between"><span>{t("erp.quotes.subtotal")}</span><span className="font-medium">{formatMoney(String(subtotal), currency)}</span></div><div className="flex justify-between"><span>{t("erp.quotes.discount_total")}</span><span className="font-medium">{formatMoney(String(discountTotal), currency)}</span></div><div className="flex justify-between text-base font-semibold"><span>{t("erp.quotes.total_label")}</span><span>{formatMoney(String(total), currency)}</span></div></div><div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.quotes.notes")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label><label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.quotes.terms")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} /></label></div><div className="flex items-center justify-end gap-3 border-t border-surface-border pt-5"><button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600" onClick={props.onClose} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? t("common.saving") : t("common.save")}</button></div></form></div></div>;
}

function QuoteDetailDrawer(props: { quote: QuoteRecord; onClose: () => void; onStatusChange: () => void }) {
  const { quote } = props;
  const [actionError, setActionError] = useState("");

  async function doAction(action: string, body?: Record<string, unknown>) {
    setActionError("");
    try {
      const response = await fetchJson(`/erp/quotes/${quote.id}/${action}`, { body, csrf: true, method: "POST", workspaceId: "" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Action failed");
      props.onStatusChange();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "Action failed");
    }
  }

  const isDraft = quote.status === "draft";
  const isSent = quote.status === "sent";
  const isAccepted = quote.status === "accepted";

  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-2xl overflow-auto bg-white p-6 shadow-xl"><div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{t("erp.quotes.view")}</h2><button className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.close")}</button></div>{actionError && <Banner variant="error" message={actionError} onClose={() => setActionError("")} />}<div className="space-y-6"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-2xl font-semibold tracking-tight text-slate-900">{quote.number}</h3><p className="mt-1 text-sm text-slate-500">{quote.customerName || "-"}</p></div><QuoteStatusBadge status={quote.status} /></div><div className="grid gap-4 sm:grid-cols-3"><DetailField label={t("erp.quotes.date")} value={new Date(quote.createdAt).toLocaleDateString()} /><DetailField label={t("erp.quotes.currency")} value={quote.currency} /><DetailField label={t("erp.quotes.total")} value={formatMoney(quote.total, quote.currency)} /></div><div><h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.quotes.lines")}</h4><div className="overflow-hidden rounded-lg border border-surface-border"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase text-slate-500"><th className="px-3 py-2 font-medium">{t("erp.quotes.line_name")}</th><th className="px-3 py-2 font-medium">{t("erp.quotes.line_qty")}</th><th className="px-3 py-2 font-medium">{t("erp.quotes.line_unit_price")}</th><th className="px-3 py-2 font-medium">{t("erp.quotes.line_discount")}</th><th className="px-3 py-2 text-right font-medium">{t("erp.quotes.line_subtotal")}</th></tr></thead><tbody className="divide-y divide-slate-100">{quote.lines.map((line) => <tr key={line.id}><td className="px-3 py-2">{line.name}</td><td className="px-3 py-2">{line.quantity}</td><td className="px-3 py-2">{formatMoney(line.unitPrice, quote.currency)}</td><td className="px-3 py-2">{line.discountPercent}%</td><td className="px-3 py-2 text-right font-medium">{formatMoney(line.total, quote.currency)}</td></tr>)}</tbody></table></div><div className="mt-2 space-y-1 text-right text-sm"><div className="flex justify-between"><span>{t("erp.quotes.subtotal")}</span><span>{formatMoney(quote.subtotal, quote.currency)}</span></div><div className="flex justify-between"><span>{t("erp.quotes.discount_total")}</span><span>{formatMoney(quote.discountTotal, quote.currency)}</span></div><div className="flex justify-between text-base font-semibold"><span>{t("erp.quotes.total_label")}</span><span>{formatMoney(quote.total, quote.currency)}</span></div></div></div>{quote.notes && <DetailField label={t("erp.quotes.notes")} value={quote.notes} />}{quote.terms && <DetailField label={t("erp.quotes.terms")} value={quote.terms} />}<div className="flex flex-wrap gap-2 border-t border-surface-border pt-5">{isDraft && <><button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => { if (confirm(t("erp.quotes.send_confirm"))) void doAction("send"); }} type="button">{t("erp.quotes.send")}</button><button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600" onClick={() => props.onClose()} type="button">{t("erp.quotes.edit")}</button><button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" onClick={() => { if (confirm(t("erp.quotes.delete_confirm"))) void doAction("delete"); }} type="button">{t("erp.quotes.delete")}</button></>}{isSent && <><button className="rounded-xl bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700" onClick={() => { if (confirm(t("erp.quotes.accept_confirm"))) void doAction("accept"); }} type="button">{t("erp.quotes.accept")}</button><button className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700" onClick={() => { const reason = prompt(t("erp.quotes.reject_placeholder")); if (reason) void doAction("reject", { reason }); }} type="button">{t("erp.quotes.reject")}</button><button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" onClick={() => { if (confirm(t("erp.quotes.cancel_confirm"))) void doAction("cancel"); }} type="button">{t("erp.quotes.cancel")}</button></>}{isAccepted && <button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" onClick={() => { if (confirm(t("erp.quotes.cancel_confirm"))) void doAction("cancel"); }} type="button">{t("erp.quotes.cancel")}</button>}</div></div></div></div>;
}

function EmptyState(props: { onNew: () => void }) { return <div className="flex items-center justify-center py-20"><div className="text-center"><h3 className="text-lg font-semibold text-slate-950">{t("erp.quotes.no_quotes_title")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.quotes.no_quotes_description")}</p><button className="mt-4 rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={props.onNew} type="button">{t("erp.quotes.create_first")}</button></div></div>; }
function QuoteStatusBadge(props: { status: string }) { const colors: Record<string, string> = { draft: "bg-slate-100 text-slate-600", sent: "bg-blue-100 text-blue-800", accepted: "bg-green-100 text-green-800", rejected: "bg-red-100 text-red-800", expired: "bg-amber-100 text-amber-800", canceled: "bg-slate-200 text-slate-500" }; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100 text-slate-600"}`}>{t(`erp.quotes.status_${props.status}`)}</span>; }
function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) { if (props.totalPages <= 1) return null; return <div className="flex items-center justify-center gap-2 pt-2"><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)} type="button">&larr;</button><span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page >= props.totalPages} onClick={() => props.onPageChange(props.page + 1)} type="button">&rarr;</button></div>; }
function Banner(props: { variant: "error" | "success"; message: string; onClose: () => void }) { const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"; return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 text-current opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button></div>; }
function DetailField(props: { label: string; value: string | null | undefined }) { return <div><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p><p className="mt-0.5 text-sm text-slate-900">{props.value || "-"}</p></div>; }
function formatMoney(value: string | null | undefined, currency: string): string { return value ? `${currency} ${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-"; }
