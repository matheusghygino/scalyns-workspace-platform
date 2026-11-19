import assert from "node:assert/strict";
import test from "node:test";
import { calculateDocumentTotals, centsToMoney, FinancialError, MAX_LINE_QUANTITY, moneyToCents } from "./financial.js";

test("decimal cents do not accumulate binary floating point errors", () => {
  assert.equal(centsToMoney(moneyToCents(0.1) + moneyToCents(0.2)), "0.30");
  assert.equal(moneyToCents("001.2300"), 123n);
  assert.equal(centsToMoney(moneyToCents("999999999999.99")), "999999999999.99");
});

test("percentage discounts round half up per line and headers sum the same cents", () => {
  const result = calculateDocumentTotals(Array.from({ length: 3 }, () => ({ quantity: 1, unitPrice: "0.05", discountPercent: 10 })));
  assert.deepEqual(result.lines.map((line) => line.total), ["0.04", "0.04", "0.04"]);
  assert.equal(result.subtotal, "0.15");
  assert.equal(result.discountTotal, "0.03");
  assert.equal(result.total, "0.12");
});

test("fixed discounts apply once to the line, not to each unit", () => {
  const result = calculateDocumentTotals([{ quantity: 3, unitPrice: "10.00", discountAmount: "5.00" }]);
  assert.equal(result.total, "25.00");
  assert.equal(result.discountTotal, "5.00");
});

test("fractional percentages and full discounts remain exact", () => {
  assert.equal(calculateDocumentTotals([{ quantity: 1, unitPrice: 10, discountPercent: 12.34 }]).total, "8.77");
  assert.equal(calculateDocumentTotals([{ quantity: 1, unitPrice: 10, discountPercent: 100 }]).total, "0.00");
});

test("ambiguous and excessive discounts cannot produce financial documents", () => {
  assert.throws(() => calculateDocumentTotals([{ quantity: 1, unitPrice: 10, discountAmount: 1, discountPercent: 10 }]), /conflicting_discounts/);
  assert.throws(() => calculateDocumentTotals([{ quantity: 1, unitPrice: 10, discountAmount: 11 }]), /discount_exceeds_subtotal/);
  assert.throws(() => calculateDocumentTotals([{ quantity: 1, unitPrice: 10, discountPercent: 101 }]), /invalid_discount/);
});

test("invalid, sub-cent and out-of-range amounts are rejected before persistence", () => {
  for (const value of [NaN, Infinity, -1, "NaN", "", "0.001", "1.005", "1000000000000.00"]) assert.throws(() => moneyToCents(value), FinancialError);
  assert.throws(() => centsToMoney(-1n), FinancialError);
});

test("line and document storage limits are checked independently", () => {
  assert.throws(() => calculateDocumentTotals([{ quantity: MAX_LINE_QUANTITY + 1, unitPrice: 1 }]), /invalid_quantity/);
  assert.throws(() => calculateDocumentTotals([{ quantity: 0.5, unitPrice: 1 }]), /invalid_quantity/);
  assert.throws(() => calculateDocumentTotals([{ quantity: 2, unitPrice: "999999999999.99" }]), /amount_out_of_range/);
  assert.throws(() => calculateDocumentTotals([{ quantity: 1, unitPrice: "999999999999.99" }, { quantity: 1, unitPrice: "0.01" }]), /amount_out_of_range/);
  assert.throws(() => calculateDocumentTotals([]), /at_least_one_line/);
});
