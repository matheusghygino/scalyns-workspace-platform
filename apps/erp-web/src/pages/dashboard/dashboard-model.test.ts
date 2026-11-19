import assert from "node:assert/strict";
import test from "node:test";
import type { ErpDashboardAnalytics } from "@scalyns/erp-domain";
import { dashboardChange, dashboardCsv, dashboardMoney, dashboardQuery, defaultDashboardPreferences, moneyDifference, periodDates, readDashboardPreferences, validDashboardFilters } from "./dashboard-model";

test("period shortcuts use inclusive UTC dates around leap days and quarter boundaries", () => {
  assert.deepEqual(periodDates("7d", new Date("2024-03-01T01:00:00Z")), { from: "2024-02-24", to: "2024-03-01" });
  assert.deepEqual(periodDates("quarter", new Date("2026-10-22T12:00:00Z")), { from: "2026-10-01", to: "2026-10-22" });
  assert.equal(validDashboardFilters({ from: "2026-02-30", to: "2026-03-01", currency: "BRL", grain: "auto" }), false);
  assert.equal(dashboardQuery({ from: "2026-01-01", to: "2026-01-31", currency: "USD", grain: "week" }), "from=2026-01-01&to=2026-01-31&grain=week&currency=USD");
});

test("dashboard money preserves cents beyond the JS safe integer range, including negative values below one", () => {
  assert.equal(dashboardMoney("9007199254740993.07", "USD", "en"), "$9,007,199,254,740,993.07");
  assert.equal(dashboardMoney("-0.25", "USD", "en"), "-$0.25");
  assert.equal(moneyDifference("0.10", "0.30"), "-0.20");
  assert.equal(dashboardChange("150.00", "100.00"), 50);
  assert.equal(dashboardChange("0.00", "0.00"), null);
  assert.equal(dashboardChange("-50.00", "-100.00"), 50);
});

test("personal layouts recover safely from unavailable/corrupted storage and unknown or duplicate widgets", () => {
  assert.deepEqual(readDashboardPreferences("invalid"), defaultDashboardPreferences());
  const saved = defaultDashboardPreferences("finance"); saved.compare = false; saved.sections.reverse();
  assert.deepEqual(readDashboardPreferences(JSON.stringify(saved)), saved);
  const corrupted = readDashboardPreferences(JSON.stringify({ view: "sales", sections: [{ id: "injected", visible: true, size: "full" }, saved.sections[0], saved.sections[0]] }));
  assert.equal(corrupted.sections.length, 10); assert.equal(new Set(corrupted.sections.map((row) => row.id)).size, 10);
});

test("analysis CSV preserves snapshot scope, negative decimals and escaped untrusted spreadsheet labels", () => {
  const data = { workspaceId: "company-a", period: { from: "2026-01-01", to: "2026-01-31" }, previousPeriod: { from: "2025-12-01", to: "2025-12-31" }, currency: "BRL", asOf: "2026-10-22", generatedAt: "2026-10-22T00:00:00Z", current: { billed: "0.10", operatingBalance: "-0.20" }, previous: { billed: "0.00", operatingBalance: "0.00" }, snapshot: { openReceivables: "10.00" }, trend: [], aging: [], commitments: [], quotes: [], orders: [], topCustomers: [{ id: "a", label: '=HYPERLINK("https://example.test")', amount: "0.10", count: 1 }], topItems: [], expenseCategories: [], stockRisks: [], dueSoon: [] } as unknown as ErpDashboardAnalytics;
  const csv = dashboardCsv(data, "pt-BR");
  assert.ok(csv.startsWith("\uFEFF")); assert.ok(csv.includes('"workspace_id"')); assert.ok(csv.includes('"company-a"'));
  assert.ok(csv.includes('"-0.20"')); assert.ok(!csv.includes("'-0.20"));
  assert.ok(csv.includes('"\'=HYPERLINK(""https://example.test"")"'));
  assert.ok(csv.includes("not net profit")); assert.ok(csv.includes("current_snapshot"));
});
