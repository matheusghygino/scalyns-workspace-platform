import assert from "node:assert/strict";
import test from "node:test";
import { encryptSecret } from "../../shared/crypto/secrets.js";
import { numberState, readNumberStates, readThreadState, resourceState, safeQuoFreshness, writeThreadState } from "./quo-sync-state.js";
import { inboxCursorScope, readInboxCursor, writeInboxCursor } from "./communication.pagination.js";

test("fixed discovery windows keep their cursors until complete and new windows overlap the prior cutoff", () => {
  const now = "2026-11-02T12:00:00.000Z";
  const initial = numberState(undefined, now); initial.recent.pageToken = "opaque-provider-cursor";
  const encoded = encryptSecret(JSON.stringify({ PNsynthetic: initial }), "synthetic-state-key");
  const restored = readNumberStates(encoded, "synthetic-state-key", "2026-11-02T12:01:00.000Z");
  assert.equal(numberState(restored.PNsynthetic, "2026-11-02T12:01:00.000Z").recent.before, now);
  assert.equal(restored.PNsynthetic!.recent.pageToken, "opaque-provider-cursor");
  restored.PNsynthetic!.recent.done = true;
  const next = numberState(restored.PNsynthetic, "2026-11-02T12:01:00.000Z");
  assert.equal(next.recent.after, "2026-11-02T11:55:00.000Z"); assert.equal(next.recent.pageToken, undefined);
});

test("thread paging state is encrypted at rest and the recent/history split has no timestamp gap", () => {
  const target = "2026-11-02T12:00:00.000Z";
  const resource = resourceState(undefined, "2026-11-02T11:59:00.000Z", target);
  assert.ok(Date.parse(resource.history.before) > Date.parse(resource.recent.after!));
  resource.recent.pageToken = "opaque+/cursor==";
  const saved = writeThreadState({ targetThrough: target, messages: resource }, "synthetic-state-key");
  assert.ok(!JSON.stringify(saved).includes("opaque+/cursor=="));
  assert.equal(readThreadState(saved, "synthetic-state-key").messages!.recent.pageToken, "opaque+/cursor==");
});

test("public freshness only contains coverage metadata and Inbox cursors are bound to workspace and filters", () => {
  const freshness = safeQuoFreshness({ latestActivityAt: "2026-11-02T12:00:00.000Z", recentPending: true, pageToken: "synthetic-private-cursor", numbers: [{ phoneNumberId: "PNsynthetic", label: "Sales", pageToken: "synthetic-private-cursor", pendingThreads: 4 }] });
  assert.equal(freshness!.recentPending, true); assert.equal(freshness!.numbers[0]!.pendingThreads, 4); assert.ok(!JSON.stringify(freshness).includes("synthetic-private-cursor"));
  const scope = inboxCursorScope("workspace-a", { status: "all", q: "Amelia" });
  const cursor = writeInboxCursor("6c6c8b4c-dcba-4c74-b8ce-38a410b9542a", new Date("2026-11-02T12:00:00Z"), scope);
  assert.ok(readInboxCursor(cursor, scope));
  assert.throws(() => readInboxCursor(cursor, inboxCursorScope("workspace-b", { status: "all", q: "Amelia" })), /inbox_cursor_invalid/);
  assert.throws(() => readInboxCursor(cursor, inboxCursorScope("workspace-a", { status: "all", q: "Other" })), /inbox_cursor_invalid/);
});
