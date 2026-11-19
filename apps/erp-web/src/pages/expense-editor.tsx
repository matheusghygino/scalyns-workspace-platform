import { getLocale, t } from "@scalyns/sdk";
import { moneyToCents } from "@scalyns/erp-domain";
import { Alert, Button, Field, Input, Overlay, Select, Textarea } from "@scalyns/ui";
import { useId, useRef, useState, type FormEvent } from "react";
import { erpText as text } from "../erp-text";
import { financialErrorText, financialRequest } from "../financial-api";
import { dateInput, expenseFormBody, ExpenseFormError, type ExpenseRecord } from "./expense-form-model";
import { itemMoney } from "./item-form-model";
import { useErpDemoCurrency } from "../erp-demo";

export interface ExpenseLookups { vendors: Array<{ id: string; displayName: string }>; categories: Array<{ id: string; name: string }>; }
const paymentMethods = ["cash", "bank_transfer", "credit_card", "debit_card", "check", "pix", "other"];

export function ExpenseEditor({ expense, lookups, onClose, onSaved, workspaceId }: { expense: ExpenseRecord | null; lookups: ExpenseLookups; onClose: () => void; onSaved: () => void; workspaceId: string }) {
  const defaultCurrency = useErpDemoCurrency();
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lock = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const hasPayment = Boolean(expense && moneyToCents(expense.amountPaid) > 0n);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const values = Object.fromEntries([...new FormData(event.currentTarget).entries()].map(([key, value]) => [key, String(value)]));
    let body: ReturnType<typeof expenseFormBody>;
    setError(null); setInvalid(false);
    try { body = expenseFormBody(values, expense); }
    catch (failure) { if (failure instanceof ExpenseFormError) setInvalid(true); else setError(failure); return; }
    lock.current = true; setBusy(true);
    try { await financialRequest(expense ? `/erp/expenses/${encodeURIComponent(expense.id)}` : "/erp/expenses", { method: expense ? "PATCH" : "POST", body, csrf: true, workspaceId }); onSaved(); }
    catch (failure) { setError(failure); }
    finally { lock.current = false; setBusy(false); }
  }

  return <Overlay closeLabel={t("common.close")} footer={<div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>{t("common.cancel")}</Button><Button disabled={busy} form={formId} type="submit" variant="primary">{t(busy ? "common.saving" : "common.save")}</Button></div>} initialFocusRef={nameRef} onClose={() => { if (!busy) onClose(); }} open placement="right" size="md" title={t(expense ? "erp.expenses.edit" : "erp.expenses.new")}>
    <form className="space-y-5" id={formId} onSubmit={submit}>
      {error ? <Alert tone="danger">{financialErrorText(error)}</Alert> : null}{invalid ? <Alert tone="danger">{t("erp.expenses.required_fields")}</Alert> : null}
      {hasPayment ? <Alert tone="info">{text("Existing payments are preserved. The new total cannot be lower than the paid amount.", "Os pagamentos existentes são preservados. O novo total não pode ser menor que o valor já pago.")}<p className="mt-2 font-semibold">{text("Already paid", "Já pago")}: {itemMoney(expense!.amountPaid, expense!.currency, getLocale())}</p></Alert> : null}
      <fieldset className="space-y-4" disabled={busy}>
        <Field label={t("erp.expenses.description")}><Input defaultValue={expense?.description ?? ""} name="description" ref={nameRef} required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("erp.expenses.type")}><Select aria-label={t("erp.expenses.type")} defaultValue={expense?.type ?? "expense"} name="type"><option value="expense">{t("erp.expenses.type_expense")}</option><option value="bill">{t("erp.expenses.type_bill")}</option></Select></Field>
          {!hasPayment && (!expense || ["draft", "open"].includes(expense.status)) ? <Field label={t("erp.expenses.status")}><Select aria-label={t("erp.expenses.status")} defaultValue={expense?.status ?? "open"} name="status"><option value="open">{t("erp.expenses.status_open")}</option><option value="draft">{t("erp.expenses.status_draft")}</option></Select></Field> : <Field label={t("erp.expenses.status")}><Input readOnly value={t(`erp.expenses.status_${expense?.status}`)} /></Field>}
          <Field label={t("erp.expenses.amount")}><Input defaultValue={expense?.amount ?? ""} min={hasPayment ? expense!.amountPaid : "0.01"} name="amount" required step="0.01" type="number" /></Field>
          <Field label={t("erp.expenses.currency")}><Input defaultValue={expense?.currency ?? defaultCurrency} maxLength={3} minLength={3} name="currency" readOnly={hasPayment} required /></Field>
          <Field label={t("erp.expenses.vendor")}><Select aria-label={t("erp.expenses.vendor")} defaultValue={expense?.vendorId ?? ""} name="vendorId"><option value="">—</option>{expense?.vendorId && !lookups.vendors.some((vendor) => vendor.id === expense.vendorId) ? <option value={expense.vendorId}>{expense.vendorName ?? expense.vendorId}</option> : null}{lookups.vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.displayName}</option>)}</Select></Field>
          <Field label={t("erp.expenses.category")}><Select aria-label={t("erp.expenses.category")} defaultValue={expense?.categoryId ?? ""} name="categoryId"><option value="">—</option>{expense?.categoryId && !lookups.categories.some((category) => category.id === expense.categoryId) ? <option value={expense.categoryId}>{expense.categoryName ?? expense.categoryId}</option> : null}{lookups.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></Field>
          <Field label={t("erp.expenses.issue_date")}><Input defaultValue={dateInput(expense?.issueDate)} name="issueDate" type="date" /></Field>
          <Field label={t("erp.expenses.due_date")}><Input defaultValue={dateInput(expense?.dueDate)} name="dueDate" type="date" /></Field>
          <Field label={t("erp.expenses.payment_method")}><Select aria-label={t("erp.expenses.payment_method")} defaultValue={expense?.paymentMethod ?? ""} disabled={hasPayment} name="paymentMethod"><option value="">—</option>{paymentMethods.map((method) => <option key={method} value={method}>{t(`erp.invoices.method_${method}`)}</option>)}</Select></Field>
          <Field label={t("erp.expenses.reference")}><Input defaultValue={expense?.referenceNumber ?? ""} name="referenceNumber" readOnly={hasPayment} /></Field>
        </div>
        <Field label={t("erp.expenses.notes")}><Textarea aria-label={t("erp.expenses.notes")} defaultValue={expense?.notes ?? ""} name="notes" rows={3} /></Field>
      </fieldset>
    </form>
  </Overlay>;
}

export function ExpensePayment({ expense, onClose, onSaved, workspaceId }: { expense: ExpenseRecord; onClose: () => void; onSaved: () => void; workspaceId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lock = useRef(false);
  const formId = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const values = new FormData(event.currentTarget);
    lock.current = true; setBusy(true); setError(null);
    try { await financialRequest(`/erp/expenses/${encodeURIComponent(expense.id)}/pay`, { method: "POST", csrf: true, workspaceId, body: { amount: String(values.get("amount") ?? ""), paymentMethod: String(values.get("method") ?? "bank_transfer"), referenceNumber: String(values.get("reference") ?? "").trim() } }); onSaved(); }
    catch (failure) { setError(failure); }
    finally { lock.current = false; setBusy(false); }
  }
  return <Overlay closeLabel={t("common.close")} description={`${t("erp.expenses.balance")}: ${itemMoney(expense.balanceDue, expense.currency, getLocale())}`} footer={<div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>{t("common.cancel")}</Button><Button disabled={busy} form={formId} type="submit" variant="primary">{t(busy ? "common.saving" : "common.save")}</Button></div>} onClose={() => { if (!busy) onClose(); }} open size="sm" title={t("erp.expenses.pay")}>
    <form className="space-y-4" id={formId} onSubmit={submit}>{error ? <Alert tone="danger">{financialErrorText(error)}</Alert> : null}<fieldset className="space-y-4" disabled={busy}>
      <Field label={t("erp.expenses.payment_amount")}><Input defaultValue={expense.balanceDue} max={expense.balanceDue} min="0.01" name="amount" required step="0.01" type="number" /></Field>
      <Field label={t("erp.expenses.payment_method")}><Select aria-label={t("erp.expenses.payment_method")} defaultValue={expense.paymentMethod ?? "bank_transfer"} name="method">{paymentMethods.map((method) => <option key={method} value={method}>{t(`erp.invoices.method_${method}`)}</option>)}</Select></Field>
      <Field label={t("erp.expenses.reference")}><Input name="reference" /></Field>
    </fieldset></form>
  </Overlay>;
}
