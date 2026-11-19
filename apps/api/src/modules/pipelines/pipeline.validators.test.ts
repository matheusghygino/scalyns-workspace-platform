import test from "node:test";
import assert from "node:assert/strict";

import { createLeadNoteSchema, updateLeadNoteSchema } from "./pipeline.validators.js";

test("validates lead note creation", () => {
  const parsed = createLeadNoteSchema.parse({ body: "Client asked to follow up Friday morning." });

  assert.equal(parsed.body, "Client asked to follow up Friday morning.");
});

test("rejects empty lead notes", () => {
  assert.equal(createLeadNoteSchema.safeParse({ body: "" }).success, false);
});

test("rejects overly long lead notes", () => {
  assert.equal(createLeadNoteSchema.safeParse({ body: "x".repeat(5001) }).success, false);
});

test("validates lead note updates", () => {
  const parsed = updateLeadNoteSchema.parse({ body: "Updated note" });

  assert.deepEqual(parsed, { body: "Updated note" });
});
