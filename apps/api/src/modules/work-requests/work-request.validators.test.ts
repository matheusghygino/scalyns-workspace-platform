import test from "node:test";
import assert from "node:assert/strict";

import { createChecklistItemSchema, createWorkRequestCategorySchema, createWorkRequestCommentSchema, createWorkRequestSchema, listWorkRequestsQuerySchema, updateChecklistItemSchema, updateWorkRequestCategorySchema, updateWorkRequestSchema } from "./work-request.validators.js";

test("validates work request creation defaults", () => {
  const parsed = createWorkRequestSchema.parse({ title: "Schedule electrician" });

  assert.equal(parsed.title, "Schedule electrician");
  assert.equal(parsed.priority, "normal");
  assert.equal(parsed.status, "new");
  assert.deepEqual(parsed.customFields, {});
});

test("rejects empty work request titles", () => {
  assert.equal(createWorkRequestSchema.safeParse({ title: "" }).success, false);
});

test("validates partial work request updates", () => {
  const parsed = updateWorkRequestSchema.parse({ priority: "urgent", status: "waiting", waitingReason: "Supplier confirmation" });

  assert.deepEqual(parsed, { priority: "urgent", status: "waiting", waitingReason: "Supplier confirmation" });
});

test("validates work request list query coercion", () => {
  const parsed = listWorkRequestsQuerySchema.parse({ limit: "25", offset: "5", quickView: "waiting" });

  assert.equal(parsed.limit, 25);
  assert.equal(parsed.offset, 5);
  assert.equal(parsed.quickView, "waiting");
});

test("validates checklist item creation", () => {
  const parsed = createChecklistItemSchema.parse({ title: "Confirm access window" });

  assert.equal(parsed.title, "Confirm access window");
  assert.equal(parsed.order, 0);
});

test("rejects empty checklist item title", () => {
  assert.equal(createChecklistItemSchema.safeParse({ title: "" }).success, false);
});

test("validates checklist item completion update", () => {
  const parsed = updateChecklistItemSchema.parse({ isCompleted: true });

  assert.equal(parsed.isCompleted, true);
});

test("validates work request comment creation", () => {
  const parsed = createWorkRequestCommentSchema.parse({ body: "Client confirmed the appointment window." });

  assert.equal(parsed.body, "Client confirmed the appointment window.");
});

test("rejects empty work request comments", () => {
  assert.equal(createWorkRequestCommentSchema.safeParse({ body: "" }).success, false);
});

test("rejects overly long work request comments", () => {
  assert.equal(createWorkRequestCommentSchema.safeParse({ body: "x".repeat(5001) }).success, false);
});

test("validates work request category creation", () => {
  const parsed = createWorkRequestCategorySchema.parse({ color: "#2563eb", name: "Permit Follow-up" });

  assert.equal(parsed.name, "Permit Follow-up");
  assert.equal(parsed.color, "#2563eb");
  assert.equal(parsed.order, 0);
});

test("applies default work request category color", () => {
  const parsed = createWorkRequestCategorySchema.parse({ name: "Scheduling" });

  assert.equal(parsed.color, "#64748b");
});

test("rejects empty work request category name", () => {
  assert.equal(createWorkRequestCategorySchema.safeParse({ name: "" }).success, false);
});

test("validates partial work request category updates", () => {
  const parsed = updateWorkRequestCategorySchema.parse({ color: "#16a34a" });

  assert.deepEqual(parsed, { color: "#16a34a" });
});
