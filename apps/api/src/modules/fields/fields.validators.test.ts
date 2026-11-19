import test from "node:test";
import assert from "node:assert/strict";

import { createFieldSchema, updateFieldSchema } from "./fields.validators.js";

test("validates contact custom field definition", () => {
  const parsed = createFieldSchema.parse({ dataType: "text", entityType: "contact", key: "favorite_color", label: "Favorite color" });

  assert.equal(parsed.entityType, "contact");
});

test("rejects invalid custom field key", () => {
  assert.throws(() => createFieldSchema.parse({ dataType: "text", entityType: "contact", key: "Favorite Color", label: "Favorite color" }));
});

test("update field schema does not accept key changes", () => {
  assert.equal(updateFieldSchema.safeParse({ key: "new_key" }).success, true);
  assert.deepEqual(updateFieldSchema.parse({ key: "new_key" }), {});
});

test("accepts ERP customer and vendor field entities", () => {
  for (const entityType of ["customer", "vendor"] as const) {
    const parsed = createFieldSchema.parse({ dataType: "text", entityType, key: "sector_note", label: "Sector note" });
    assert.equal(parsed.entityType, entityType);
  }
});
