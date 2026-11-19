import assert from "node:assert/strict";
import test from "node:test";
import { itemBody, ItemFormError, itemMoney } from "./item-form-model";

const values = { name: "Manutenção", currency: "BRL", unit: "hour", salesPrice: "", costPrice: "", reorderPoint: "", barcode: "", description: "" };
const options = { itemType: "product" as const, automaticSku: false, sku: "ABC", category: "", trackInventory: true };

test("clearing catalog optional fields stays distinct from an explicit zero", () => {
  const cleared = itemBody(values, options);
  assert.equal(cleared.salesPrice, "");
  assert.equal(cleared.costPrice, "");
  assert.equal(cleared.reorderPoint, "");
  assert.equal(cleared.category, "");
  assert.equal(cleared.barcode, "");
  const zero = itemBody({ ...values, salesPrice: "0", costPrice: "0.00", reorderPoint: "0" }, options);
  assert.equal(zero.salesPrice, 0);
  assert.equal(zero.costPrice, 0);
  assert.equal(zero.reorderPoint, 0);
});

test("automatic SKU preview is never submitted as a reserved final code", () => {
  assert.equal(itemBody(values, { ...options, automaticSku: true, sku: "P-00001" }).sku, "");
  assert.equal(itemBody(values, { ...options, sku: " ação -- 123 " }).sku, "ACAO-123");
});

test("service conversion disables inventory and clears its reorder threshold", () => {
  const body = itemBody({ ...values, reorderPoint: "10" }, { ...options, itemType: "service" });
  assert.equal(body.trackInventory, false);
  assert.equal(body.reorderPoint, "");
});

test("invalid numeric values and fractional reorder thresholds cannot produce a write payload", () => {
  for (const value of ["-1", "NaN", "Infinity", "abc"]) assert.throws(() => itemBody({ ...values, salesPrice: value }, options), ItemFormError);
  assert.throws(() => itemBody({ ...values, reorderPoint: "1.5" }, options), ItemFormError);
  assert.throws(() => itemBody(values, { ...options, sku: "   " }), ItemFormError);
});

test("localized catalog money does not turn missing amounts into a zero balance", () => {
  assert.equal(itemMoney(null, "USD", "en"), "—");
  assert.equal(itemMoney("", "BRL", "pt-BR"), "—");
  assert.notEqual(itemMoney("0.00", "USD", "en"), "—");
  assert.equal(itemMoney("1234.50", "USD", "en"), "$1,234.50");
  assert.match(itemMoney("1234.50", "BRL", "pt-BR"), /1\.234,50/);
});
