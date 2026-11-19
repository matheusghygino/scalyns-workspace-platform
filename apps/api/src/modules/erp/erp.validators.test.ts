import assert from "node:assert/strict";
import test from "node:test";
import { createCustomerSchema, createExpenseSchema, createInvoiceSchema, createItemSchema, createOrderSchema, createQuoteSchema, createVendorSchema, payExpenseSchema, recordPaymentSchema, updateItemSchema } from "./erp.validators.js";

test("item PATCH preserves explicit clears rather than coercing them to zero", () => {
  const result = updateItemSchema.parse({ salesPrice: "", costPrice: "", reorderPoint: "", category: "", barcode: "", description: "" });
  assert.equal(result.salesPrice, "");
  assert.equal(result.costPrice, "");
  assert.equal(result.reorderPoint, "");
  assert.equal(result.category, "");
  assert.equal(updateItemSchema.parse({}).salesPrice, undefined);
});

test("item numeric zero and string zero remain valid amounts", () => {
  const result = createItemSchema.parse({ name: "Produto gratuito", salesPrice: 0, costPrice: "0.00", reorderPoint: "0" });
  assert.equal(result.salesPrice, 0);
  assert.equal(result.costPrice, 0);
  assert.equal(result.reorderPoint, 0);
});

test("catalog monetary fields reject invalid numbers and inventory thresholds stay integral", () => {
  for (const value of [-1, NaN, Infinity, "Infinity", "not-a-number"]) assert.equal(updateItemSchema.safeParse({ salesPrice: value }).success, false);
  assert.equal(updateItemSchema.safeParse({ reorderPoint: 1.5 }).success, false);
});

test("all sales documents reject ambiguous discounts and sub-cent prices", () => {
  const customerId = "11111111-1111-4111-8111-111111111111";
  for (const schema of [createQuoteSchema, createOrderSchema, createInvoiceSchema]) {
    assert.equal(schema.safeParse({ customerId, lines: [{ name: "Line", unitPrice: 1.005 }] }).success, false);
    assert.equal(schema.safeParse({ customerId, lines: [{ name: "Line", unitPrice: 10, discountAmount: 1, discountPercent: 10 }] }).success, false);
    assert.equal(schema.safeParse({ customerId, lines: [{ name: "Line", unitPrice: 10, discountAmount: 11 }] }).success, false);
    const valid = schema.parse({ customerId, currency: "usd", lines: [{ name: "Line", unitPrice: "0.05", discountPercent: "10.00" }] });
    assert.equal(valid.currency, "USD");
    assert.equal(valid.lines[0]!.unitPrice, 0.05);
  }
});

test("payments and expenses require positive whole cents and reject null or boolean amounts", () => {
  for (const amount of [0, 0.001, "0.005", null, false, Infinity]) {
    assert.equal(recordPaymentSchema.safeParse({ amount }).success, false);
    assert.equal(payExpenseSchema.safeParse({ amount }).success, false);
    assert.equal(createExpenseSchema.safeParse({ description: "Expense", amount }).success, false);
  }
  assert.equal(recordPaymentSchema.parse({ amount: "0.01" }).amount, 0.01);
  assert.equal(createExpenseSchema.parse({ description: "Expense", amount: 1, paymentMethod: "" }).paymentMethod, "");
});

test("customers and vendors accept a native sector", () => {
  assert.equal(createCustomerSchema.parse({ displayName: "Acme", sector: "Construction" }).sector, "Construction");
  assert.equal(createVendorSchema.parse({ displayName: "Supplier", sector: "Materials" }).sector, "Materials");
});
