import test from "node:test";
import assert from "node:assert/strict";

import { createOrganizationSchema } from "./organizations.validators.js";

test("validates organization with domain", () => {
  const parsed = createOrganizationSchema.parse({ name: "Acme", domain: "https://www.ACME.COM" });

  assert.equal(parsed.domain, "acme.com");
});

test("rejects organization without name", () => {
  assert.throws(() => createOrganizationSchema.parse({ domain: "acme.com" }));
});

test("rejects organization without identifier", () => {
  assert.throws(() => createOrganizationSchema.parse({ name: "Acme" }));
});

test("accepts organization with phone identifier", () => {
  const parsed = createOrganizationSchema.parse({ name: "Acme", primaryPhone: "123" });

  assert.equal(parsed.primaryPhone, "123");
});

test("accepts a native organization sector", () => {
  const parsed = createOrganizationSchema.parse({ name: "Acme", domain: "acme.com", sector: "Construction" });

  assert.equal(parsed.sector, "Construction");
});
