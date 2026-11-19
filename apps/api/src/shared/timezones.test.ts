import test from "node:test";
import assert from "node:assert/strict";

import { safeTimezone } from "./timezones.js";

test("accepts valid IANA timezones", () => {
  assert.equal(safeTimezone("America/New_York"), "America/New_York");
  assert.equal(safeTimezone("America/Sao_Paulo"), "America/Sao_Paulo");
});

test("falls back to UTC for invalid or missing values", () => {
  assert.equal(safeTimezone("Not/AZone"), "UTC");
  assert.equal(safeTimezone(""), "UTC");
  assert.equal(safeTimezone(undefined), "UTC");
  assert.equal(safeTimezone(42), "UTC");
});
