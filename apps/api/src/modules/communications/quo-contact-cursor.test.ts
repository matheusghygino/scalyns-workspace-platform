import assert from "node:assert/strict";
import test from "node:test";
import { encryptSecret } from "../../shared/crypto/secrets.js";
import { isInvalidQuoContactCursorError, readQuoContactCursor } from "./quo-contact-cursor.js";
import { QuoRequestError } from "./quo-client.js";

const key = "synthetic-cursor-encryption";

test("contact cursors round-trip unchanged from plaintext and encrypted storage", () => {
  const cursor = "opaque+/cursor==";
  assert.deepEqual(readQuoContactCursor(cursor, key), { pageToken: cursor, reset: false });
  assert.deepEqual(readQuoContactCursor(encryptSecret(cursor, key), key), { pageToken: cursor, reset: false });
  assert.deepEqual(readQuoContactCursor(" opaque cursor ", key), { pageToken: " opaque cursor ", reset: false });
  for (const empty of [null, undefined, ""]) assert.deepEqual(readQuoContactCursor(empty, key), { reset: false });
});

test("masked, broken and unreadable stored cursors restart without forwarding ciphertext", () => {
  for (const broken of ["********", "enc:v1:broken", "enc:v2:unsupported", "   ", 123, {}, encryptSecret("opaque-cursor", "old-synthetic-key")]) {
    assert.deepEqual(readQuoContactCursor(broken, key), { reset: true });
  }
});

test("only a contacts GET 400 for pageToken qualifies for cursor recovery", () => {
  const base = { provider: "quo" as const, endpoint: "/v1/contacts", method: "GET", code: "quo_request_failed", upstreamStatus: 400, correlationId: "synthetic-correlation", retryable: false };
  for (const path of ["/pageToken", "pageToken", "query.pageToken", "/query/pageToken"]) {
    assert.equal(isInvalidQuoContactCursorError(new QuoRequestError({ ...base, fields: [{ path, message: "Invalid cursor" }] })), true);
  }
  assert.equal(isInvalidQuoContactCursorError(new QuoRequestError({ ...base, providerMessage: "/pageToken: Invalid cursor" })), true);
  for (const diagnostic of [
    { ...base, upstreamStatus: 401, fields: [{ path: "/pageToken", message: "Unauthorized" }] },
    { ...base, upstreamStatus: 429, retryable: true, fields: [{ path: "/pageToken", message: "Rate limited" }] },
    { ...base, endpoint: "/v1/messages", fields: [{ path: "/pageToken", message: "Invalid cursor" }] },
    { ...base, method: "POST", fields: [{ path: "/pageToken", message: "Invalid cursor" }] },
    { ...base, fields: [{ path: "/customFields", message: "Invalid field" }], providerMessage: "/pageToken: unrelated context" },
    { ...base, providerMessage: "Invalid contacts request" },
  ]) assert.equal(isInvalidQuoContactCursorError(new QuoRequestError(diagnostic)), false);
  assert.equal(isInvalidQuoContactCursorError(new Error("/pageToken: Invalid cursor")), false);
});
