import test from "node:test";
import assert from "node:assert/strict";

import { deterministicEventId, isTimezone, normalizeMinutes, snapshotFromGoogle, threeWayMerge, validateSchedule, type SyncSnapshot } from "./calendar.mapping.js";

const schedule = { allDay: false, endAt: "2026-05-01T15:00:00.000Z", startAt: "2026-05-01T14:00:00.000Z", timezone: "America/New_York" };
const base: SyncSnapshot = { description: null, reminderMinutes: [], schedule, title: "Visit Smith" };

test("deterministic event ids are stable per connection/activity/calendar/generation", () => {
  const first = deterministicEventId("c", "a", "cal", 1);
  assert.equal(first, deterministicEventId("c", "a", "cal", 1));
  assert.notEqual(first, deterministicEventId("c", "a", "cal", 2));
  assert.match(first, /^[0-9a-v]+$/);
});

test("timezone validation accepts IANA names and rejects garbage", () => {
  assert.equal(isTimezone("America/New_York"), true);
  assert.equal(isTimezone("Not/AZone"), false);
});

test("all-day schedules require date anchors with exclusive end", () => {
  assert.throws(() => validateSchedule({ allDay: true, endAt: "2026-05-02T05:00:00.000Z", startAt: "2026-05-01T05:00:00.000Z", timezone: "UTC" }), /calendar_all_day_date_required/);
  assert.doesNotThrow(() => validateSchedule({ allDay: true, endAt: "2026-05-02T00:00:00.000Z", startAt: "2026-05-01T00:00:00.000Z", timezone: "UTC" }));
});

test("end must be after start", () => {
  assert.throws(() => validateSchedule({ allDay: false, endAt: schedule.startAt, startAt: schedule.endAt, timezone: "UTC" }), /calendar_invalid_schedule/);
});

test("three-way merge keeps disjoint changes from both sides", () => {
  const crm: SyncSnapshot = { ...base, title: "Visit Smith (CRM)" };
  const google: SyncSnapshot = { ...base, description: "Gate code 4231" };
  const result = threeWayMerge(base, crm, google);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.merged.title, "Visit Smith (CRM)");
  assert.equal(result.merged.description, "Gate code 4231");
});

test("three-way merge flags same-field conflicts instead of overwriting", () => {
  const crm: SyncSnapshot = { ...base, title: "CRM title" };
  const google: SyncSnapshot = { ...base, title: "Google title" };
  const result = threeWayMerge(base, crm, google);
  assert.deepEqual(result.conflicts, ["title"]);
});

test("three-way merge accepts apply-both when the other side equals base", () => {
  const crm: SyncSnapshot = { ...base, schedule: { ...schedule, startAt: "2026-05-01T13:00:00.000Z", endAt: "2026-05-01T14:00:00.000Z" } };
  const result = threeWayMerge(base, crm, base);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.merged.schedule.startAt, "2026-05-01T13:00:00.000Z");
});

test("reminder minutes normalize, dedupe and cap at five values", () => {
  assert.deepEqual(normalizeMinutes([30, 10, 30, -5, 99999, 5, 60, 120, 240, 480]), [5, 10, 30, 60, 120]);
});

test("snapshotFromGoogle rejects recurring events instead of silently flattening them", () => {
  assert.throws(() => snapshotFromGoogle({ end: { dateTime: schedule.endAt }, recurrence: ["RRULE:FREQ=WEEKLY;COUNT=4"], start: { dateTime: schedule.startAt }, summary: "Weekly" }, "UTC"), /calendar_recurring_event_unsupported/);
});

test("snapshotFromGoogle keeps timezone and date anchors", () => {
  const snapshot = snapshotFromGoogle({ end: { date: "2026-05-02" }, start: { date: "2026-05-01" }, summary: "All day review" }, "America/New_York");
  assert.equal(snapshot.schedule.allDay, true);
  assert.equal(snapshot.schedule.startAt, "2026-05-01T00:00:00.000Z");
  assert.equal(snapshot.schedule.endAt, "2026-05-02T00:00:00.000Z");
});
