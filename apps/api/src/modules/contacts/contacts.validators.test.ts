import test from "node:test";
import assert from "node:assert/strict";

import { createContactSchema } from "./contacts.validators.js";

test("validates person contact with name", () => {
  const parsed = createContactSchema.parse({ firstName: "Ada", primaryEmail: "ADA@EXAMPLE.COM" });

  assert.equal(parsed.type, "person");
  assert.equal(parsed.primaryEmail, "ada@example.com");
});

test("rejects person contact without a name", () => {
  assert.throws(() => createContactSchema.parse({ primaryEmail: "person@example.com" }));
});

test("accepts custom fields as JSON object", () => {
  const parsed = createContactSchema.parse({ firstName: "Ada", primaryEmail: "ada@example.com", customFields: { segment: "enterprise" } });

  assert.deepEqual(parsed.customFields, { segment: "enterprise" });
});

test("rejects person contact without identifier", () => {
  assert.throws(() => createContactSchema.parse({ firstName: "Ada" }));
});

test("accepts person contact with phone identifier", () => {
  const parsed = createContactSchema.parse({ firstName: "Ada", primaryPhone: "+55 11 99999-0000" });

  assert.equal(parsed.primaryPhone, "+55 11 99999-0000");
});
