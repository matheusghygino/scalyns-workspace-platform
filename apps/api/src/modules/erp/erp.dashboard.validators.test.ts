import assert from "node:assert/strict";
import test from "node:test";
import { dashboardPeriods, erpDashboardDetailsSchema, erpDashboardQuerySchema } from "./erp.dashboard.validators.js";

test("dashboard filters reject impossible dates, reversed/oversized periods and currency injection", () => {
  for (const value of [
    { from: "2026-02-30", to: "2026-03-01" }, { from: "2026-03-10", to: "2026-03-01" },
    { from: "2024-01-01", to: "2025-01-01" }, { currency: "BRL' OR true" }, { grain: "year" },
  ]) assert.equal(erpDashboardQuerySchema.safeParse(value).success, false);
  assert.equal(erpDashboardQuerySchema.parse({ from: "2024-01-01", to: "2024-12-31", currency: "USD" }).currency, "USD");
});

test("comparison uses the preceding inclusive window of exactly the same length across leap years", () => {
  const query = erpDashboardQuerySchema.parse({ from: "2024-03-01", to: "2024-03-07" });
  assert.deepEqual(dashboardPeriods(query), { previous: { from: "2024-02-23", to: "2024-02-29" }, grain: "day" });
  assert.equal(dashboardPeriods(erpDashboardQuerySchema.parse({ from: "2026-01-01", to: "2026-12-31" })).grain, "month");
});

test("drilldowns have bounded pagination, explicit kinds and validated document identifiers", () => {
  assert.equal(erpDashboardDetailsSchema.parse({ kind: "receivables", overdue: "true" }).limit, 25);
  for (const value of [{ kind: "sql" }, { kind: "inventory", limit: 101 }, { kind: "invoices", page: -1 }, { kind: "expenses", recordId: "other-tenant" }]) {
    assert.equal(erpDashboardDetailsSchema.safeParse(value).success, false);
  }
});
