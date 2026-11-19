import { getLocale, t } from "@scalyns/sdk";
import { calculateDocumentTotals } from "@scalyns/erp-domain";
import { Alert, Button, Card, Field, Input, Overlay, Select, Textarea } from "@scalyns/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { financialErrorText, financialRequest } from "../financial-api";
import { erpText as text } from "../erp-text";
import { itemMoney } from "./item-form-model";
import { useErpDemoCurrency } from "../erp-demo";

export interface QuoteRecord {
  id: string; number: string; status: string; customerId: string; customerName: string | null;
  subtotal: string; discountTotal: string; total: string; currency: string; notes: string | null; terms: string | null; createdAt?: string;
  lines: Array<{ id: string; itemId: string | null; lineType: string; name: string; description?: string | null; quantity: number; unitPrice: string; discountAmount: string; discountPercent: string; total: string }>;
}
interface CustomerOption { id: string; displayName: string; }
interface ItemOption { id: string; name: string; itemType: "product" | "service"; salesPrice: string | null; currency: string; }
interface DraftLine { key: number; itemId: string; lineType: string; name: string; description: string; quantity: number; unitPrice: string; discountAmount: string; discountPercent: string; discountMode: "percent" | "amount"; }

export function QuoteEditor({ onClose, onSaved, quote, workspaceId }: { onClose: () => void; onSaved: () => void; quote: QuoteRecord | null; workspaceId: string }) {
  const defaultCurrency = useErpDemoCurrency();
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerId, setCustomerId] = useState(quote?.customerId ?? "");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerOption | null>(null);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [itemSearch, setItemSearch] = useState("");
  const [lookupError, setLookupError] = useState(false);
  const [currency, setCurrency] = useState(quote?.currency ?? defaultCurrency);
  const [lines, setLines] = useState<DraftLine[]>(() => quote?.lines.map((line, key) => ({ ...line, key, description: line.description ?? "", itemId: line.itemId ?? "", discountMode: Number(line.discountAmount) > 0 ? "amount" : "percent" })) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [missingCustomer, setMissingCustomer] = useState(false);
  const sequence = useRef(lines.length);
  const lock = useRef(false);
  const formId = useId();

  useEffect(() => {
    if (quote) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void financialRequest<{ customers: CustomerOption[] }>(`/erp/customers?limit=25&search=${encodeURIComponent(customerSearch)}`, { workspaceId, signal: controller.signal })
        .then((result) => { if (!controller.signal.aborted) setCustomers(result.customers); })
        .catch(() => { if (!controller.signal.aborted) setLookupError(true); });
    }, customerSearch ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [customerSearch, quote, workspaceId]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void financialRequest<{ items: ItemOption[] }>(`/erp/items?limit=25&search=${encodeURIComponent(itemSearch)}`, { workspaceId, signal: controller.signal })
        .then((result) => { if (!controller.signal.aborted) setItems(result.items); })
        .catch(() => { if (!controller.signal.aborted) setLookupError(true); });
    }, itemSearch ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [itemSearch, workspaceId]);

  function add(item?: ItemOption) {
    setLines((current) => [...current, { key: sequence.current++, itemId: item?.id ?? "", lineType: item?.itemType ?? "custom", name: item?.name ?? "", description: "", quantity: 1, unitPrice: item?.salesPrice ?? "0.00", discountAmount: "0", discountPercent: "0", discountMode: "percent" }]);
  }
  function patch(key: number, values: Partial<DraftLine>) { setLines((current) => current.map((line) => line.key === key ? { ...line, ...values } : line)); }
  const numericLines = lines.map((line) => ({ ...line, unitPrice: line.unitPrice || "0", discountAmount: line.discountAmount || "0", discountPercent: line.discountPercent || "0" }));
  let calculation: ReturnType<typeof calculateDocumentTotals> | null = null;
  let calculationError: unknown = null;
  if (numericLines.length) { try { calculation = calculateDocumentTotals(numericLines); } catch (failure) { calculationError = failure; } }
  const format = (value: string) => itemMoney(value, currency, getLocale());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    setMissingCustomer(!customerId);
    if (!customerId || !calculation) return;
    const form = new FormData(event.currentTarget);
    lock.current = true; setBusy(true); setError(null);
    try {
      await financialRequest(quote ? `/erp/quotes/${encodeURIComponent(quote.id)}` : "/erp/quotes", { method: quote ? "PATCH" : "POST", csrf: true, workspaceId, body: {
        customerId, currency, notes: String(form.get("notes") ?? ""), terms: String(form.get("terms") ?? ""),
        lines: numericLines.map((line, index) => ({ itemId: line.itemId, lineType: line.lineType, name: line.name, description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, discountAmount: line.discountAmount, discountPercent: line.discountPercent, sortOrder: index })),
      } });
      onSaved();
    } catch (failure) { setError(failure); }
    finally { lock.current = false; setBusy(false); }
  }

  return <Overlay closeLabel={t("common.close")} footer={<div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>{t("common.cancel")}</Button><Button disabled={busy || !calculation} form={formId} type="submit" variant="primary">{t(busy ? "common.saving" : "common.save")}</Button></div>} onClose={() => { if (!busy) onClose(); }} open placement="right" size="lg" title={t(quote ? "erp.quotes.edit" : "erp.quotes.new")}>
    <form className="space-y-5" id={formId} onSubmit={submit}>
      {error ? <Alert tone="danger">{financialErrorText(error)}</Alert> : null}
      {missingCustomer ? <Alert tone="danger">{t("erp.quotes.select_customer")}</Alert> : null}
      <fieldset className="space-y-5" disabled={busy}>
        <div className="grid gap-4 sm:grid-cols-2">
          {quote ? <Field label={t("erp.quotes.customer")}><Input readOnly value={quote.customerName ?? ""} /></Field> : <div className="space-y-2"><Input aria-label={text("Search customers", "Buscar clientes")} onChange={(event) => setCustomerSearch(event.target.value)} placeholder={text("Search customers", "Buscar clientes")} type="search" value={customerSearch} /><Field label={t("erp.quotes.customer")}><Select aria-label={t("erp.quotes.customer")} onChange={(event) => { setCustomerId(event.target.value); setSelectedCustomer(customers.find((customer) => customer.id === event.target.value) ?? null); setMissingCustomer(false); }} required value={customerId}><option value="">{t("erp.quotes.select_customer")}</option>{[...customers, ...(selectedCustomer && !customers.some((customer) => customer.id === selectedCustomer.id) ? [selectedCustomer] : [])].map((customer) => <option key={customer.id} value={customer.id}>{customer.displayName}</option>)}</Select></Field></div>}
          <Field description={text("Choose currency before adding lines; catalog prices are not converted automatically.", "Escolha a moeda antes de adicionar linhas; preços do catálogo não são convertidos automaticamente.")} label={t("erp.quotes.currency")}><Select aria-label={t("erp.quotes.currency")} disabled={busy || lines.length > 0} onChange={(event) => setCurrency(event.target.value)} value={currency}>{[...new Set(["BRL", "USD", "EUR", currency])].map((value) => <option key={value} value={value}>{value}</option>)}</Select></Field>
        </div>
        {lookupError ? <Alert tone="warning">{text("Some lookup data could not be loaded. Retry opening the form if needed.", "Alguns dados de consulta não foram carregados. Reabra o formulário para tentar novamente, se necessário.")}</Alert> : null}
        <Card actions={<Button onClick={() => add()} size="sm">{text("Add custom line", "Adicionar linha livre")}</Button>} title={t("erp.quotes.lines")}>
          <Input aria-label={text("Search catalog", "Buscar no catálogo")} onChange={(event) => setItemSearch(event.target.value)} placeholder={text("Search catalog", "Buscar no catálogo")} type="search" value={itemSearch} />
          <div className="mt-3 flex max-h-40 flex-wrap gap-2 overflow-auto">{items.filter((item) => item.currency === currency).map((item) => <Button key={item.id} onClick={() => add(item)} size="sm">{item.name}</Button>)}</div>
        </Card>
        <div className="space-y-4">{lines.map((line, index) => <Card actions={<Button onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))} size="sm" variant="dangerSecondary">{t("common.remove")}</Button>} key={line.key} title={`${text("Line", "Linha")} ${index + 1}`}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t("erp.quotes.line_name")}><Input onChange={(event) => patch(line.key, { name: event.target.value })} required value={line.name} /></Field>
            <Field label={t("erp.quotes.line_qty")}><Input min="1" onChange={(event) => patch(line.key, { quantity: Number(event.target.value) })} required step="1" type="number" value={line.quantity} /></Field>
            <Field label={t("erp.quotes.line_unit_price")}><Input min="0" onChange={(event) => patch(line.key, { unitPrice: event.target.value })} required step="0.01" type="number" value={line.unitPrice} /></Field>
            <Field label={text("Discount type", "Tipo de desconto")}><Select aria-label={`${text("Discount type", "Tipo de desconto")} ${index + 1}`} onChange={(event) => patch(line.key, { discountMode: event.target.value as "amount" | "percent", discountPercent: "0", discountAmount: "0" })} value={line.discountMode}><option value="percent">{text("Percentage", "Percentual")}</option><option value="amount">{text("Fixed amount", "Valor fixo")}</option></Select></Field>
            <Field label={line.discountMode === "amount" ? text("Discount amount", "Valor do desconto") : text("Discount (%)", "Desconto (%)")}><Input max={line.discountMode === "amount" ? undefined : "100"} min="0" onChange={(event) => patch(line.key, line.discountMode === "amount" ? { discountAmount: event.target.value, discountPercent: "0" } : { discountPercent: event.target.value, discountAmount: "0" })} step="0.01" type="number" value={line.discountMode === "amount" ? line.discountAmount : line.discountPercent} /></Field>
            <div><p className="text-xs font-semibold text-text-muted">{text("Line total", "Total da linha")}</p><p className="mt-2 font-semibold">{calculation?.lines[index] ? format(calculation.lines[index]!.total) : "—"}</p></div>
          </div>
        </Card>)}</div>
        {calculationError ? <Alert tone="danger">{financialErrorText(calculationError)}</Alert> : null}
        <Card><dl className="grid gap-4 sm:grid-cols-3">{[[text("Subtotal", "Subtotal"), calculation?.subtotal], [text("Discounts", "Descontos"), calculation?.discountTotal], [t("erp.quotes.total"), calculation?.total]].map(([label, value]) => <div key={label}><dt className="text-xs font-semibold text-text-muted">{label}</dt><dd className="mt-1 text-lg font-semibold">{value ? format(value) : "—"}</dd></div>)}</dl></Card>
        <Field label={t("erp.quotes.notes")}><Textarea aria-label={t("erp.quotes.notes")} defaultValue={quote?.notes ?? ""} name="notes" rows={3} /></Field>
        <Field label={t("erp.quotes.terms")}><Textarea aria-label={t("erp.quotes.terms")} defaultValue={quote?.terms ?? ""} name="terms" rows={3} /></Field>
      </fieldset>
    </form>
  </Overlay>;
}
