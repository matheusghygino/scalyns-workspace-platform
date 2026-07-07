import test from "node:test";
import assert from "node:assert/strict";

import { createCsrfToken, isMutableMethod, verifyCsrfToken } from "./csrf.js";

const csrfSecret = "test-csrf-secret-with-length";

test("creates stable CSRF token for a session", () => {
  const first = createCsrfToken({ csrfSecret, sessionId: "session-1", userId: "user-1" });
  const second = createCsrfToken({ csrfSecret, sessionId: "session-1", userId: "user-1" });

  assert.equal(first, second);
});

test("verifies CSRF token against session and user", () => {
  const token = createCsrfToken({ csrfSecret, sessionId: "session-1", userId: "user-1" });

  assert.equal(
    verifyCsrfToken({ actualToken: token, csrfSecret, expectedSessionId: "session-1", expectedUserId: "user-1" }),
    true,
  );
});

test("rejects CSRF token for another session", () => {
  const token = createCsrfToken({ csrfSecret, sessionId: "session-1", userId: "user-1" });

  assert.equal(
    verifyCsrfToken({ actualToken: token, csrfSecret, expectedSessionId: "session-2", expectedUserId: "user-1" }),
    false,
  );
});

test("classifies mutable HTTP methods", () => {
  assert.equal(isMutableMethod("POST"), true);
  assert.equal(isMutableMethod("PATCH"), true);
  assert.equal(isMutableMethod("PUT"), true);
  assert.equal(isMutableMethod("DELETE"), true);
  assert.equal(isMutableMethod("GET"), false);
  assert.equal(isMutableMethod("HEAD"), false);
  assert.equal(isMutableMethod("OPTIONS"), false);
});
