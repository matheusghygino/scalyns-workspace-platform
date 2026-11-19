import assert from "node:assert/strict";
import test from "node:test";
import { dateDisplay, dateInput, expenseFormBody, type ExpenseRecord } from "./expense-form-model";

const values = { amount: "150.00", description: "Edited notes", currency: "BRL", status: "open", type: "expense", paymentMethod: "", referenceNumber: "", issueDate: "2026-01-02", dueDate: "2026-02-02", vendorId: "", categoryId: "", notes: "Updated" };
const partial: ExpenseRecord = { id: "expense", type: "expense", status: "partially_paid", description: "Expense", amount: "100.00", amountPaid: "40.00", balanceDue: "60.00", currency: "BRL", paymentMethod: "bank_transfer", referenceNumber: "PAY-40", vendorId: null, vendorName: null, categoryId: null, categoryName: null, issueDate: "2026-01-02T00:00:00Z", dueDate: null, notes: null };

test("editing partially paid expenses does not resubmit protected payment details or reset status", () => {
  const body = expenseFormBody(values, partial);
  assert.equal(body.amount, 150);
  assert.equal(body.notes, "Updated");
  for (const key of ["currency", "status", "paymentMethod", "referenceNumber", "amountPaid", "balanceDue"]) assert.equal(key in body, false);
});

test("a new expense can omit a payment method and explicitly clear optional fields", () => {
  const body = expenseFormBody(values, null);
  assert.equal(body.paymentMethod, "");
  assert.equal(body.vendorId, "");
  assert.equal(body.categoryId, "");
  assert.equal(body.status, "open");
  assert.equal(body.currency, "BRL");
});

test("expense issue dates keep the business day instead of substituting the creation timestamp", () => {
  assert.equal(dateInput(partial.issueDate), "2026-01-02");
  assert.equal(dateInput(null), "");
  assert.equal(expenseFormBody(values, partial).issueDate, "2026-01-02");
  assert.equal(dateDisplay(partial.issueDate, "pt-BR"), "02/01/2026");
  assert.equal(dateDisplay(partial.issueDate, "en"), "1/2/2026");
});
