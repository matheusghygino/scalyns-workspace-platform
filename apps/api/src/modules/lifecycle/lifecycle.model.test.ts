import assert from "node:assert/strict";
import test from "node:test";
import { classifyLifecycle, computeLifecycleFacts, defaultLifecycleConfig } from "./lifecycle.model.js";

const now = new Date("2026-11-02T12:00:00Z");
const day = 86_400_000;
const config = defaultLifecycleConfig;

test("completed services classify a client into the portfolio and derive generic facts", () => {
  const events = [
    { occurredAt: new Date(now.getTime() - 20 * day), kind: "completed" as const, provider: "jobber", amount: 200, currency: "BRL" },
    { occurredAt: new Date(now.getTime() - 5 * day), kind: "contact" as const, provider: "quo" },
  ];
  const facts = computeLifecycleFacts(events, now, config);
  assert.equal(facts.isClient, true);
  assert.equal(facts.serviceCount, 1);
  assert.equal(facts.completedValue, 200);
  assert.equal(facts.inactive, false);
  assert.deepEqual(classifyLifecycle(facts), { pipelineKey: "follow_up", stageKey: "active", reason: "active_client" });
});

test("a future scheduled service moves an active client to service_scheduled", () => {
  const events = [
    { occurredAt: new Date(now.getTime() - 30 * day), kind: "completed" as const, provider: "jobber" },
    { occurredAt: new Date(now.getTime() + 3 * day), kind: "scheduled" as const, provider: "jobber" },
  ];
  const facts = computeLifecycleFacts(events, now, config);
  assert.equal(facts.hasScheduledService, true);
  assert.deepEqual(classifyLifecycle(facts), { pipelineKey: "follow_up", stageKey: "service_scheduled", reason: "scheduled_client" });
});

test("a lapsed client without future service is classified into re-engagement", () => {
  const events = [{ occurredAt: new Date(now.getTime() - 200 * day), kind: "completed" as const, provider: "jobber" }];
  const facts = computeLifecycleFacts(events, now, config);
  assert.equal(facts.inactive, true);
  assert.deepEqual(classifyLifecycle(facts), { pipelineKey: "re_engagement", stageKey: "eligible", reason: "inactive_client" });
});

test("regular cadence marks a client recurring; a single service does not", () => {
  const recurring = [0, 14, 28].map((offset) => ({ occurredAt: new Date(now.getTime() - offset * day), kind: "completed" as const, provider: "jobber" }));
  assert.equal(computeLifecycleFacts(recurring, now, config).recurring, true);
  assert.equal(classifyLifecycle(computeLifecycleFacts(recurring, now, config)).stageKey, "recurring");

  const single = [{ occurredAt: new Date(now.getTime() - 5 * day), kind: "completed" as const, provider: "jobber" }];
  assert.equal(computeLifecycleFacts(single, now, config).recurring, false);
});

test("a prospect with only a future service stays in sales as service_scheduled", () => {
  const events = [{ occurredAt: new Date(now.getTime() + 2 * day), kind: "scheduled" as const, provider: "jobber" }];
  const facts = computeLifecycleFacts(events, now, config);
  assert.equal(facts.isClient, false);
  assert.deepEqual(classifyLifecycle(facts), { pipelineKey: "sales", stageKey: "service_scheduled", reason: "scheduled_prospect" });
});

test("contacts with no commercial evidence do not produce a customer card", () => {
  const events = [{ occurredAt: new Date(now.getTime() - day), kind: "contact" as const, provider: "quo" }];
  assert.deepEqual(classifyLifecycle(computeLifecycleFacts(events, now, config)), { pipelineKey: "sales", stageKey: "new", reason: "no_commercial_evidence" });
});
