import assert from "node:assert/strict";
import test from "node:test";

import { addCalendarDaysAt, dayKey, localDaysBetween, nextLocalDayAt, zonedDateTimeToUtc } from "./marketing-sequence.time.js";

test("zonedDateTimeToUtc resolves New York daylight saving time", () => {
  assert.equal(zonedDateTimeToUtc(2026, 1, 15, 9, 0, "America/New_York").toISOString(), "2026-01-15T14:00:00.000Z");
  assert.equal(zonedDateTimeToUtc(2026, 7, 15, 9, 0, "America/New_York").toISOString(), "2026-07-15T13:00:00.000Z");
});

test("addCalendarDaysAt keeps the local send hour across DST", () => {
  const start = zonedDateTimeToUtc(2026, 3, 7, 9, 0, "America/New_York");
  const plusTwo = addCalendarDaysAt(start, 2, "America/New_York", 9, 0);
  assert.equal(plusTwo.toISOString(), "2026-03-09T13:00:00.000Z");
  assert.equal(dayKey(plusTwo, "America/New_York"), "2026-03-09");
});

test("localDaysBetween counts calendar days in the configured timezone", () => {
  const left = zonedDateTimeToUtc(2026, 3, 7, 23, 0, "America/New_York");
  const right = zonedDateTimeToUtc(2026, 3, 9, 1, 0, "America/New_York");
  assert.equal(localDaysBetween(left, right, "America/New_York"), 2);
});

test("nextLocalDayAt always advances beyond the supplied instant", () => {
  const now = zonedDateTimeToUtc(2026, 7, 15, 18, 0, "America/New_York");
  const next = nextLocalDayAt(now, "America/New_York", 9, 0);
  assert.ok(next.getTime() > now.getTime());
  assert.equal(dayKey(next, "America/New_York"), "2026-07-16");
});
