import assert from "node:assert/strict";
import test from "node:test";
import { computeAcquisitionCycles, businessPeriodContains, type AcquisitionDemand, type AcquisitionService } from "./acquisition-cycle.model.js";
import { normalizeAnalyticsFilters } from "../analytics/analytics.period.js";

const at = (days: number) => new Date(Date.UTC(2026, 0, 1 + days, 15));
const demand = (id: string, days: number, values: Partial<AcquisitionDemand> = {}): AcquisitionDemand => ({ id, customerKey: "contact:one", occurredAt: at(days), dateSource: "source_request", source: "google_local_services", leadId: id, contactId: "one", name: "Customer", allowReactivation: true, visible: true, ...values });
const service = (id: string, days: number): AcquisitionService => ({ id, customerKey: "contact:one", occurredAt: at(days), leadId: "sales", contactId: "one", visible: true });
const build = (demands: AcquisitionDemand[], services: AcquisitionService[]) => computeAcquisitionCycles(demands, services, { timezone: "America/New_York", asOf: at(400) });

test("Sales and Follow-up share one acquisition; only the first completed cleaning establishes a win", () => {
  const result = build([demand("sales", 0), demand("portfolio-copy", 6, { allowReactivation: false }), demand("repeat-request", 30)], [service("cleaning-one", 5), service("cleaning-two", 35)]);
  assert.equal(result.cycles.length, 1);
  assert.equal(result.cycles[0]!.acquiredAt?.toISOString(), at(0).toISOString());
  assert.equal(result.cycles[0]!.firstServiceAt?.toISOString(), at(5).toISOString());
  assert.equal(result.cycles[0]!.serviceIds.length, 2);
  assert.equal(result.decisions.find((entry) => entry.demand.id === "repeat-request")!.reason, "recurring");
});

test("exactly 90 days stays recurring; >90 days opens one pending reacquisition with its own first cleaning", () => {
  const result = build([demand("sales", 0), demand("day90", 95), demand("day91", 96), demand("second-call", 100)], [service("first", 5), service("return", 110), service("repeat", 130)]);
  assert.equal(result.cycles.length, 2);
  assert.equal(result.decisions.find((entry) => entry.demand.id === "day90")!.reason, "recurring");
  assert.equal(result.decisions.find((entry) => entry.demand.id === "day91")!.reason, "reactivated");
  assert.equal(result.cycles[1]!.acquiredAt?.toISOString(), at(96).toISOString());
  assert.equal(result.cycles[1]!.firstServiceAt?.toISOString(), at(110).toISOString());
  assert.equal(result.cycles[1]!.demandIds.length, 2);
});

test("request on day 89 and cleaning on day 95 stays in the original cycle", () => {
  const result = build([demand("initial", 0), demand("return", 94)], [service("first", 5), service("repeat", 100)]);
  assert.equal(result.cycles.length, 1);
  assert.equal(result.cycles[0]!.serviceIds.length, 2);
});

test("historical service imported today cannot create a current-period lead; card moves are not new demands", () => {
  const result = build([demand("imported-card", 200, { allowReactivation: false, dateSource: "jobber_job_created_at" }), demand("unknown", 200, { occurredAt: null })], [service("historical-cleaning", 0), service("return-without-request", 205)]);
  assert.equal(result.cycles.length, 1);
  assert.equal(result.cycles[0]!.kind, "historical");
  assert.equal(result.cycles[0]!.acquiredAt, null);
  assert.equal(result.decisions.find((entry) => entry.demand.id === "imported-card")!.reason, "historical_card");
  assert.equal(result.decisions.find((entry) => entry.demand.id === "unknown")!.reason, "unknown_date");
});

test("Won card alone is not a service-confirmed win; late older history recomputes the same result independently of input order", () => {
  const request = demand("won-card", 100);
  const without = build([request], []);
  assert.equal(without.cycles[0]!.firstServiceAt, null);
  const early = build([request], [service("old", 50), service("new", 110)]);
  const reversed = build([request], [service("new", 110), service("old", 50)]);
  assert.deepEqual(early, reversed);
  assert.equal(early.cycles.length, 1);
  assert.equal(early.cycles[0]!.firstServiceAt?.toISOString(), at(50).toISOString());
});

test("a date filter uses business timezone, includes all of the final day, and handles DST", () => {
  const filters = normalizeAnalyticsFilters({ timezone: "America/New_York", period: { from: "2026-11-01", to: "2026-11-05" } });
  assert.equal(filters.period!.from, "2026-11-01T04:00:00.000Z");
  assert.equal(filters.period!.to, "2026-11-06T05:00:00.000Z");
  assert.equal(businessPeriodContains(new Date("2026-11-06T04:59:59.999Z"), filters.period), true);
  assert.equal(businessPeriodContains(new Date("2026-11-06T05:00:00Z"), filters.period), false);
  assert.throws(() => normalizeAnalyticsFilters({ period: { from: "2026-11-05", to: "2026-11-01" } }));
});

test("reactivation never carries over the original sale amount", () => {
  const result = build([demand("initial", 0, { valueAmount: "500.00", valueCurrency: "USD" }), demand("return", 100, { valueAmount: "500.00", valueCurrency: "USD" })], [service("first", 5), service("returned", 110)]);
  assert.equal(result.cycles[0]!.valueAmount, "500.00");
  assert.equal(result.cycles[1]!.kind, "reactivated");
  assert.equal(result.cycles[1]!.valueAmount, null);
});

test("restricted lineage prevents duplicates without exposing private attribution or card details", () => {
  const result = build([demand("private", 0, { visible: false, name: "Private customer title", source: "Private campaign", pipelineId: "private-pipeline", valueAmount: "900.00", tags: ["private-tag"] }), demand("public", 5, { name: "Public customer", source: "Quo", pipelineId: "public-pipeline", valueAmount: "100.00" })], []);
  const cycle = result.cycles[0]!;
  assert.equal(result.cycles.length, 1);
  assert.equal(cycle.name, "Public customer");
  assert.equal(cycle.source, "Quo");
  assert.equal(cycle.pipelineId, "public-pipeline");
  assert.equal(cycle.valueAmount, "100.00");
  assert.deepEqual(cycle.tags, []);
});

test("ambiguous source identities and undated completed history cannot manufacture new customers", () => {
  const ambiguous = build([demand("shared-phone", 10, { ambiguousIdentity: true })], []);
  assert.equal(ambiguous.cycles.length, 0);
  assert.equal(ambiguous.decisions[0]!.reason, "ambiguous_identity");
  const undated = build([demand("return", 100)], [{ ...service("undated", 0), occurredAt: null }]);
  assert.equal(undated.cycles.length, 0);
  assert.deepEqual(undated.unknownServiceHistory, ["contact:one"]);
});
