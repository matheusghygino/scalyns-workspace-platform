import { getLocale, t } from "@scalyns/sdk";
import { moneyToCents } from "@scalyns/erp-domain";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingState, Overlay, PageHeader, Select, Textarea } from "@scalyns/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { RecordArchiveDialog, RecordsPagination } from "../components/record-ui";
import { erpErrorText } from "../erp-api";
import { erpText as text } from "../erp-text";
import { financialErrorText, financialRequest } from "../financial-api";
import { useErpRecords } from "../use-erp-records";
import { ExpenseEditor, ExpensePayment, type ExpenseLookups } from "./expense-editor";
import { dateDisplay, type ExpenseRecord } from "./expense-form-model";
import { itemMoney } from "./item-form-model";

const statuses = ["draft", "open", "partially_paid", "paid", "overdue", "canceled"];
const initialCounts = { total: 0, open: 0, overdue: 0, paid: 0 };
function editable(expense: ExpenseRecord) { return !["paid", "canceled"].includes(expense.status); }
function payable(expense: ExpenseRecord) { return ["open", "partially_paid", "overdue"].includes(expense.status) && moneyToCents(expense.balanceDue) > 0n; }
function unpaid(expense: ExpenseRecord) { return moneyToCents(expense.amountPaid) === 0n; }

export function ExpensesPage({ permissions, workspaceId }: { permissions: string[]; workspaceId: string }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const list = useErpRecords<ExpenseRecord, typeof initialCounts>({ collection: "expenses", initialCounts, search, status, type, typeKey: "type", workspaceId });
  const [lookups, setLookups] = useState<ExpenseLookups>({ vendors: [], categories: [] });
  const [lookupError, setLookupError] = useState(false);
  const [editor, setEditor] = useState<{ expense: ExpenseRecord | null } | null>(null);
  const [detail, setDetail] = useState<ExpenseRecord | null>(null);
  const [payment, setPayment] = useState<ExpenseRecord | null>(null);
  const [archive, setArchive] = useState<ExpenseRecord | null>(null);
  const [cancel, setCancel] = useState<ExpenseRecord | null>(null);
  const [saved, setSaved] = useState(false);
  const canManage = permissions.includes("erp.manage_expenses");
  function edit(expense: ExpenseRecord) { setDetail(null); setEditor({ expense }); }
  function changed() { setDetail(null); setSaved(true); void list.reload(); }

  useEffect(() => {
    const controller = new AbortController();
    setLookupError(false);
    void Promise.all([
      financialRequest<{ vendors: ExpenseLookups["vendors"] }>("/erp/vendors?limit=100", { workspaceId, signal: controller.signal }),
      financialRequest<{ categories: ExpenseLookups["categories"] }>("/erp/expense-categories", { workspaceId, signal: controller.signal }),
    ]).then(([vendors, categories]) => { if (!controller.signal.aborted) setLookups({ vendors: vendors.vendors, categories: categories.categories }); })
      .catch(() => { if (!controller.signal.aborted) setLookupError(true); });
    return () => controller.abort();
  }, [workspaceId]);

  return <div className="space-y-5">
    <PageHeader actions={canManage ? <Button onClick={() => setEditor({ expense: null })} variant="primary">{t("erp.expenses.new")}</Button> : undefined} description={t("erp.expenses.list_description")} eyebrow="Scalyns ERP" title={t("erp.expenses.list_title")} />
    {saved ? <Alert tone="success">{text("Expense changes saved.", "Alterações da despesa salvas.")}</Alert> : null}
    {lookupError && editor ? <Alert tone="warning">{text("Some lookup data is unavailable. Existing links are preserved.", "Alguns dados de consulta estão indisponíveis. Vínculos existentes são preservados.")}</Alert> : null}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{(["total", "open", "overdue", "paid"] as const).map((key) => <Card key={key}><p className="text-xs font-semibold uppercase text-text-muted">{t(`erp.expenses.${key}`)}</p><p className="mt-2 text-3xl font-semibold">{list.loading || list.error ? "—" : list.counts[key]}</p></Card>)}</div>
    <section className="flex flex-wrap gap-3 rounded-panel border border-surface-border bg-surface-panel p-4"><Input aria-label={t("erp.expenses.search_placeholder")} className="sm:max-w-sm" onChange={(event) => { setSearch(event.target.value); list.setPage(1); }} placeholder={t("erp.expenses.search_placeholder")} type="search" value={search} /><Select aria-label={t("erp.expenses.type")} className="w-full sm:w-auto" onChange={(event) => { setType(event.target.value); list.setPage(1); }} value={type}><option value="all">{t("erp.expenses.all_types")}</option><option value="expense">{t("erp.expenses.type_expense")}</option><option value="bill">{t("erp.expenses.type_bill")}</option></Select><Select aria-label={t("erp.expenses.status")} className="w-full sm:w-auto" onChange={(event) => { setStatus(event.target.value); list.setPage(1); }} value={status}><option value="all">{t("erp.expenses.all_statuses")}</option>{statuses.map((value) => <option key={value} value={value}>{t(`erp.expenses.status_${value}`)}</option>)}</Select></section>
    {list.loading ? <div role="status"><LoadingState label={t("common.loading")} /></div> : list.error ? <Alert tone="danger"><p>{erpErrorText(list.error)}</p><Button className="mt-3" onClick={() => void list.reload()}>{text("Try again", "Tentar novamente")}</Button></Alert>
      : !list.records.length ? <EmptyState action={canManage ? <Button onClick={() => setEditor({ expense: null })}>{t("erp.expenses.new")}</Button> : undefined} description={t("erp.expenses.no_expenses_desc")} title={t("erp.expenses.no_expenses")} /> : <>
        <div className="hidden overflow-x-auto rounded-panel border border-surface-border bg-surface-panel md:block"><table className="w-full text-left text-sm"><thead className="bg-surface-canvas text-xs uppercase text-text-muted"><tr>{["description", "vendor", "amount", "balance", "due_date", "status"].map((key) => <th className="px-4 py-3 font-semibold" key={key}>{t(`erp.expenses.${key}`)}</th>)}<th className="px-4 py-3 text-right font-semibold">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-surface-border">{list.records.map((expense) => <tr key={expense.id}><td className="px-4 py-3 font-medium">{expense.description}</td><td className="px-4 py-3 text-text-muted">{expense.vendorName || expense.categoryName || "—"}</td><td className="whitespace-nowrap px-4 py-3">{itemMoney(expense.amount, expense.currency, getLocale())}</td><td className="whitespace-nowrap px-4 py-3 font-semibold">{itemMoney(expense.balanceDue, expense.currency, getLocale())}</td><td className="px-4 py-3 text-text-muted">{dateDisplay(expense.dueDate, getLocale())}</td><td className="px-4 py-3"><ExpenseStatus status={expense.status} /></td><td className="px-4 py-3"><div className="flex justify-end gap-1"><Button onClick={() => setDetail(expense)} size="sm" variant="ghost">{t("common.view")}</Button>{canManage && editable(expense) ? <Button onClick={() => edit(expense)} size="sm" variant="ghost">{t("common.edit")}</Button> : null}{canManage && payable(expense) ? <Button onClick={() => setPayment(expense)} size="sm" variant="primary">{t("erp.expenses.pay")}</Button> : null}{canManage && unpaid(expense) && !["paid", "partially_paid"].includes(expense.status) ? <Button onClick={() => setArchive(expense)} size="sm" variant="dangerSecondary">{t("common.archive")}</Button> : null}</div></td></tr>)}</tbody></table></div>
        <div className="space-y-3 md:hidden">{list.records.map((expense) => <Card key={expense.id}><div className="flex justify-between gap-3"><h2 className="break-words font-semibold">{expense.description}</h2><ExpenseStatus status={expense.status} /></div><p className="mt-2 text-sm text-text-muted">{expense.vendorName || expense.categoryName}</p><p className="mt-2 font-semibold">{itemMoney(expense.balanceDue, expense.currency, getLocale())}</p><Button className="mt-4 w-full" onClick={() => setDetail(expense)} size="sm">{t("common.view")}</Button></Card>)}</div>
        <RecordsPagination limit={list.limit} onChange={list.setPage} page={list.page} total={list.total} />
      </>}
    {editor && canManage ? <ExpenseEditor expense={editor.expense} lookups={lookups} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); changed(); }} workspaceId={workspaceId} /> : null}
    {payment && canManage ? <ExpensePayment expense={payment} onClose={() => setPayment(null)} onSaved={() => { setPayment(null); changed(); }} workspaceId={workspaceId} /> : null}
    {detail ? <ExpenseDetail canManage={canManage} expense={detail} onCancel={() => { setDetail(null); setCancel(detail); }} onClose={() => setDetail(null)} onEdit={() => edit(detail)} onPay={() => { setDetail(null); setPayment(detail); }} /> : null}
    {archive && canManage ? <RecordArchiveDialog description={text("Expenses with payments cannot be archived.", "Despesas com pagamentos não podem ser arquivadas.")} errorMessage={financialErrorText} name={archive.description} onClose={() => setArchive(null)} onConfirm={async () => { await financialRequest(`/erp/expenses/${encodeURIComponent(archive.id)}`, { method: "DELETE", csrf: true, workspaceId }); setArchive(null); changed(); }} title={text("Archive expense", "Arquivar despesa")} /> : null}
    {cancel && canManage ? <CancelExpense expense={cancel} onClose={() => setCancel(null)} onSaved={() => { setCancel(null); changed(); }} workspaceId={workspaceId} /> : null}
  </div>;
}

function ExpenseDetail({ canManage, expense, onCancel, onClose, onEdit, onPay }: { canManage: boolean; expense: ExpenseRecord; onCancel: () => void; onClose: () => void; onEdit: () => void; onPay: () => void }) {
  const fields = [
    [t("erp.expenses.amount"), itemMoney(expense.amount, expense.currency, getLocale())],
    [text("Already paid", "Já pago"), itemMoney(expense.amountPaid, expense.currency, getLocale())],
    [t("erp.expenses.balance"), itemMoney(expense.balanceDue, expense.currency, getLocale())],
    [t("erp.expenses.issue_date"), dateDisplay(expense.issueDate, getLocale())],
    [t("erp.expenses.due_date"), dateDisplay(expense.dueDate, getLocale())],
    [t("erp.expenses.vendor"), expense.vendorName], [t("erp.expenses.category"), expense.categoryName],
    [t("erp.expenses.reference"), expense.referenceNumber],
    [t("erp.expenses.payment_method"), expense.paymentMethod ? t(`erp.invoices.method_${expense.paymentMethod}`) : "—"],
  ];
  return <Overlay closeLabel={t("common.close")} footer={<div className="flex flex-wrap justify-end gap-2">{canManage && editable(expense) ? <Button onClick={onEdit}>{t("common.edit")}</Button> : null}{canManage && payable(expense) ? <Button onClick={onPay} variant="primary">{t("erp.expenses.pay")}</Button> : null}{canManage && unpaid(expense) && !["paid", "canceled"].includes(expense.status) ? <Button onClick={onCancel} variant="dangerSecondary">{text("Cancel expense", "Cancelar despesa")}</Button> : null}</div>} onClose={onClose} open placement="right" size="md" title={expense.description}>
    <div className="space-y-5"><ExpenseStatus status={expense.status} /><dl className="grid gap-4 sm:grid-cols-2">{fields.map(([label, value]) => <div key={label}><dt className="text-xs font-semibold text-text-muted">{label}</dt><dd className="mt-1 break-words text-sm">{value || "—"}</dd></div>)}</dl>{expense.notes ? <p className="whitespace-pre-wrap text-sm">{expense.notes}</p> : null}</div>
  </Overlay>;
}

function CancelExpense({ expense, onClose, onSaved, workspaceId }: { expense: ExpenseRecord; onClose: () => void; onSaved: () => void; workspaceId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lock = useRef(false);
  const formId = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (!reason) return;
    lock.current = true; setBusy(true); setError(null);
    try { await financialRequest(`/erp/expenses/${encodeURIComponent(expense.id)}/cancel`, { method: "POST", csrf: true, workspaceId, body: { reason } }); onSaved(); }
    catch (failure) { setError(failure); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Overlay closeLabel={t("common.close")} description={expense.description} footer={<div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>{t("common.close")}</Button><Button disabled={busy} form={formId} type="submit" variant="danger">{text("Cancel expense", "Cancelar despesa")}</Button></div>} onClose={() => { if (!busy) onClose(); }} open size="sm" title={text("Cancel expense", "Cancelar despesa")}><form className="space-y-4" id={formId} onSubmit={submit}>{error ? <Alert tone="danger">{financialErrorText(error)}</Alert> : null}<Field label={t("erp.expenses.cancel_reason")}><Textarea disabled={busy} name="reason" required rows={3} /></Field></form></Overlay>;
}

function ExpenseStatus({ status }: { status: string }) { return <Badge tone={status === "paid" ? "success" : status === "overdue" ? "danger" : status === "partially_paid" ? "info" : "neutral"}>{t(`erp.expenses.status_${status}`)}</Badge>; }
