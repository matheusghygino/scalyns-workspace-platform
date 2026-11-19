import assert from "node:assert/strict";
import test from "node:test";
import {
  calendarDayCount,
  isValidCalendarDate,
  resolveScanWindow,
  startOfYesterday,
} from "./ai.window.js";

test("startOfYesterday uses local calendar midnight instead of a rolling 48-hour window", () => {
  assert.equal(
    startOfYesterday("America/New_York", new Date("2026-11-03T12:00:00.000Z")).toISOString(),
    "2026-11-02T05:00:00.000Z",
  );
  assert.equal(
    startOfYesterday("America/Sao_Paulo", new Date("2026-11-03T12:00:00.000Z")).toISOString(),
    "2026-11-02T03:00:00.000Z",
  );
});

test("startOfYesterday handles the local DST transition at midnight boundaries", () => {
  assert.equal(
    startOfYesterday("America/New_York", new Date("2026-03-09T12:00:00.000Z")).toISOString(),
    "2026-03-08T05:00:00.000Z",
  );
  assert.equal(
    startOfYesterday("America/New_York", new Date("2026-11-02T12:00:00.000Z")).toISOString(),
    "2026-11-01T04:00:00.000Z",
  );
});

test("startOfYesterday falls back to UTC for invalid timezones", () => {
  assert.equal(
    startOfYesterday("Not/AZone", new Date("2026-11-03T12:00:00.000Z")).toISOString(),
    "2026-11-02T00:00:00.000Z",
  );
});

test("resolveScanWindow resolves presets and custom inclusive dates", () => {
  const yesterdayToday = resolveScanWindow(
    { mode: "yesterday_today" },
    "America/New_York",
    new Date("2026-11-03T12:00:00.000Z"),
  );
  assert.equal(yesterdayToday.from, "2026-11-02");
  assert.equal(yesterdayToday.to, "2026-11-03");
  assert.equal(yesterdayToday.start.toISOString(), "2026-11-02T05:00:00.000Z");
  assert.equal(yesterdayToday.end.toISOString(), "2026-11-04T05:00:00.000Z");

  const lastDays = resolveScanWindow(
    { mode: "last_days", days: 3 },
    "America/Sao_Paulo",
    new Date("2026-11-03T12:00:00.000Z"),
  );
  assert.equal(lastDays.from, "2026-11-01");
  assert.equal(lastDays.to, "2026-11-03");
  assert.equal(lastDays.start.toISOString(), "2026-11-01T03:00:00.000Z");
  assert.equal(lastDays.end.toISOString(), "2026-11-04T03:00:00.000Z");
});

test("resolveScanWindow handles DST within a custom range", () => {
  const window = resolveScanWindow(
    { mode: "custom", from: "2026-03-08", to: "2026-03-09" },
    "America/New_York",
    new Date("2026-03-10T12:00:00.000Z"),
  );
  assert.equal(window.start.toISOString(), "2026-03-08T05:00:00.000Z");
  assert.equal(window.end.toISOString(), "2026-03-10T04:00:00.000Z");
  assert.equal(calendarDayCount(window.from, window.to), 2);
});

test("resolveScanWindow rejects invalid, reversed and oversized ranges", () => {
  assert.throws(
    () => resolveScanWindow({ mode: "custom", from: "2026-02-30", to: "2026-03-01" }, "UTC"),
    /ai_scan_window_invalid/,
  );
  assert.throws(
    () => resolveScanWindow({ mode: "custom", from: "2026-03-02", to: "2026-03-01" }, "UTC"),
    /ai_scan_window_invalid/,
  );
  assert.throws(
    () => resolveScanWindow({ mode: "last_days", days: 31 }, "UTC"),
    /ai_scan_window_invalid/,
  );
  assert.throws(
    () => resolveScanWindow({ mode: "custom", from: "2026-01-01", to: "2026-02-01" }, "UTC"),
    /ai_scan_window_invalid/,
  );
});

test("calendar date validation accepts real dates only", () => {
  assert.equal(isValidCalendarDate("2026-11-03"), true);
  assert.equal(isValidCalendarDate("2026-02-29"), false);
  assert.equal(isValidCalendarDate("03/11/2026"), false);
});
