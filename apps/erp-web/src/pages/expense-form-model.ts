import { centsToMoney, FinancialError, moneyToCents } from "@scalyns/erp-domain";

export interface ExpenseRecord {
  id: string; type: "expense" | "bill"; status: string; description: string;
  vendorId: string | null; vendorName: string | null; categoryId: string | null; categoryName: string | null;
  amount: string; amountPaid: string; balanceDue: string; currency: string; issueDate: string | null; dueDate: string | null;
  paymentMethod: string | null; referenceNumber: string | null; notes: string | null;
}
export class ExpenseFormError extends Error {}

export function dateInput(value: string | null | undefined): string { return value ? value.slice(0, 10) : ""; }

export function dateDisplay(value: string | null | undefined, locale: string): string {
  if (!value) return "—";
  const date = new Date(`${dateInput(value)}T00:00:00Z`);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(locale, { timeZone: "UTC" }).format(date) : "—";
}

export function expenseFormBody(values: Record<string, string>, expense: ExpenseRecord | null) {
  const amount = moneyToCents(values.amount ?? "");
  if (amount <= 0n) throw new FinancialError("invalid_amount");
  const description = (values.description ?? "").trim();
  if (!description) throw new ExpenseFormError("description_required");
  const body: Record<string, string | number> = { amount: Number(centsToMoney(amount)), description, type: values.type === "bill" ? "bill" : "expense" };
  for (const field of ["vendorId", "categoryId", "dueDate", "issueDate", "notes"]) body[field] = (values[field] ?? "").trim();
  const hasPayment = expense && moneyToCents(expense.amountPaid) > 0n;
  if (!hasPayment) {
    const currency = (values.currency ?? expense?.currency ?? "BRL").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new ExpenseFormError("invalid_currency");
    body.currency = currency;
    body.paymentMethod = values.paymentMethod ?? "";
    body.referenceNumber = (values.referenceNumber ?? "").trim();
    if (!expense || ["draft", "open"].includes(expense.status)) body.status = values.status === "draft" ? "draft" : "open";
  }
  return body;
}
